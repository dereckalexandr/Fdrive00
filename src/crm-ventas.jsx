/**
 * MÓDULO COMERCIAL (CRM · entrega 2A)
 * ----------------------------------------------------------------
 * Estación del Ejecutivo y herramientas del supervisor: inicio, embudo en columnas,
 * ficha de cada lead (contactos, tareas, historial), agenda, inventario y clientes.
 * Todo pasa por la acción "ventas" del servidor, que decide qué ve y qué puede hacer
 * cada persona; aquí solo se muestra u oculta lo que corresponde.
 * ----------------------------------------------------------------
 */
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { InputDinero } from "./campo-dinero.jsx";
import { COMUNAS_CHILE } from "../supabase/functions/api/comunas-chile.js";
import {
  ETAPAS, ETAPAS_ACTIVAS, TIPOS_CONTACTO, TIPOS_TAREA, ESTADOS_FINANCIAMIENTO,
  agruparTareas, claseTarea, textoVencimiento, leadsPorAtender, diasEnEtapa, colorDeAntiguedad, etapaNombre, soloDigitos, validarCliente, validarLead, validarTarea, solicitudDeCanal,
} from "../supabase/functions/api/ventas-core.js";
import { Inventario, Clientes } from "./crm-inventario.jsx";
import { SeccionCotizaciones } from "./crm-cotizaciones.jsx";
import { SeccionCierres, AprobacionesTodo, Ventas, TarjetaComision } from "./crm-cierres.jsx";
import { Gestion, AvisosDelSupervisor, FranjaAlertas } from "./crm-gestion.jsx";
import { SeccionTasacion, MisTasaciones, ModuloTasaciones } from "./crm-tasaciones.jsx";
import { SeccionInspeccion, ModuloInspecciones } from "./crm-inspecciones.jsx";
import { SeccionValidacion, ModuloValidaciones } from "./crm-validaciones.jsx";
import { ModuloAnuncios } from "./crm-anuncios.jsx";
import { ModuloMarketing } from "./crm-marketing.jsx";
import { ErrorBoundary } from "./error-boundary.jsx";
import { HabilitacionesEquipo } from "./crm-equipo.jsx";
import { Hoy, ProximaAccionModal, RegistrarContactoModal, cuando as cuandoTexto } from "./crm-hoy.jsx";
import { Miniatura as MiniaturaVehiculo } from "./crm-inventario.jsx";
import { ListaLeads } from "./crm-leads-lista.jsx";
import { SeccionCompra, SeccionConsignacion, ModuloCompras } from "./crm-compras.jsx";
import { BandejaWhatsapp, AjustesWhatsapp, SeccionWhatsapp, useCadaTanto } from "./crm-whatsapp.jsx";
import { ModuloProspeccion } from "./crm-prospeccion.jsx";
import { ModuloFinanzas } from "./crm-finanzas.jsx";
import { etapaDeOperacion, etapasDeTipo, ayudaDeEtapa, tipoLeadNombre, TIPOS_LEAD, validarVehiculoOfrecido } from "../supabase/functions/api/compras-core.js";
import {
  INPUT, BTN, BTN_PRIMARIO, BTN_AMBAR, clp, fechaHora, mensajeInvitacion, hace, Aviso, Cargando, Tarjeta, Campo, Modal, Pestanas, NavegacionLateral, useGuardado, DatosDelDueno, CamposCondiciones, useCarga, mensajeError, CamposVehiculo, aVehiculoForm, alPasar } from "./crm-ui.jsx";

const COLOR_ETAPA = {
  nuevo: "border-t-sky-500", contactado: "border-t-amber-500", seguimiento: "border-t-violet-500", tasacion: "border-t-indigo-500", contrato: "border-t-fuchsia-500",
  cotizado: "border-t-teal-500", reservado: "border-t-orange-500", documentos: "border-t-lime-600", ganado: "border-t-emerald-600", perdido: "border-t-stone-400",
};

/** Número para wa.me: sin signos; si es chileno de 9 dígitos, antepone 56. */
const waNumero = (tel) => { const d = soloDigitos(tel); return d.length === 9 ? `56${d}` : d; };

function aInputFecha(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const enDias = (dias, hora = 10) => { const d = new Date(); d.setDate(d.getDate() + dias); d.setHours(hora, 0, 0, 0); return d; };

/**
 * Una tarea del lead: marcar como hecha, reprogramar (nueva fecha y hora) o cancelar. En una visita, el cliente recibe
 * por correo la invitación actualizada o la cancelación, y su calendario se ajusta solo.
 */
function TareaFila({ api, t, puedeEditar, accion, clienteConCorreo = true, subtitulo = "", onAbrir = null, onAviso = null }) {
  const [modo, setModo] = useState(""); // "" | reprogramar | cancelar
  const [cuando, setCuando] = useState(() => aInputFecha(new Date(t.vence_en)));
  const [motivo, setMotivo] = useState("");
  const [aviso, setAviso] = useState(null);
  // Cambio optimista: al marcar la tarea, el visto aparece al instante; la confirmación del servidor llega después (si falla, vuelve atrás).
  const [hechaLocal, setHechaLocal] = useState(null);
  const hecha = hechaLocal === null ? !!t.hecha : hechaLocal;
  const marcar = async (v) => { setHechaLocal(v); try { await accion(() => api("tareas.hecha", { id: t.id, hecha: v })); } finally { setHechaLocal(null); } };
  const abierta = !t.hecha && !t.cancelada;
  const esVisita = t.tipo === "visita";
  const color = t.cancelada || hecha ? "text-stone-400" : claseTarea(t.vence_en) === "vencida" ? "text-rose-700" : "text-stone-800";
  const ejecutar = (op, extra, modoInv) => accion(async () => {
    setAviso(null);
    const r = await api(op, { id: t.id, ...extra });
    setModo("");
    const m = mensajeInvitacion(r && r.invitacion, modoInv);
    // En la Agenda la fila puede cambiar de grupo o desaparecer al recargar: el aviso lo muestra la Agenda.
    if (onAviso) onAviso(m); else setAviso(m);
    return r;
  });
  return (
    <li className="flex flex-col gap-1.5 py-1">
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${color}`}>
        <input type="checkbox" checked={hecha && !t.cancelada} disabled={!!t.cancelada || !puedeEditar} onChange={(e) => marcar(e.target.checked)} aria-label="Marcar como hecha" />
        {onAbrir ? (
          <button type="button" onClick={onAbrir} className="flex-1 min-w-[8rem] text-left">
            <span className="block">{t.titulo}</span>
            {subtitulo && <span className="block text-xs text-stone-500">{subtitulo}</span>}
          </button>
        ) : <span className={`flex-1 min-w-[8rem] ${hecha || t.cancelada ? "line-through" : ""}`}>{t.titulo}</span>}
        {t.cancelada && <span className="text-[11px] px-1.5 py-0.5 bg-stone-200 text-stone-600 no-underline" title={t.motivo_cancelacion || ""}>Cancelada</span>}
        {t.reprogramada_en && abierta && <span className="text-[11px] text-sky-700">Reprogramada</span>}
        <span className="text-xs whitespace-nowrap">{fechaHora(t.vence_en)}</span>
        {abierta && puedeEditar && !modo && (
          <span className="flex gap-3 text-xs w-full md:w-auto pl-7 md:pl-0">
            <button type="button" onClick={() => { setModo("reprogramar"); setAviso(null); }} className="text-sky-700 hover:underline font-medium">Reprogramar</button>
            <button type="button" onClick={() => { setModo("cancelar"); setAviso(null); }} className="text-rose-600 hover:underline font-medium">Cancelar</button>
          </span>
        )}
      </div>
      {modo === "reprogramar" && (
        <div className="flex flex-wrap items-center gap-2 pl-7">
          <input type="datetime-local" value={cuando} onChange={(e) => setCuando(e.target.value)} className={`${INPUT} md:w-60`} />
          <button type="button" onClick={() => ejecutar("tareas.reprogramar", { venceEn: new Date(cuando).toISOString() }, "cambio")} className={BTN_PRIMARIO}>Guardar nueva hora</button>
          <button type="button" onClick={() => setModo("")} className={BTN}>Volver</button>
          {esVisita && <p className="w-full text-xs text-stone-500">{clienteConCorreo ? "El cliente recibirá la nueva hora por correo y su calendario se actualizará." : "El cliente no tiene correo: avísale la nueva hora por teléfono o WhatsApp."}</p>}
        </div>
      )}
      {modo === "cancelar" && (
        <div className="flex flex-wrap items-center gap-2 pl-7">
          <input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (opcional, no se le envía al cliente)" className={`${INPUT} md:w-80`} />
          <button type="button" onClick={() => ejecutar("tareas.cancelar", { motivo }, "cancelada")} className={BTN_PRIMARIO}>{esVisita ? "Cancelar la visita" : "Cancelar la tarea"}</button>
          <button type="button" onClick={() => setModo("")} className={BTN}>Volver</button>
          {esVisita && t.invitacion_enviada && <p className="w-full text-xs text-stone-500">El cliente recibirá la cancelación por correo y la visita se quitará de su calendario.</p>}
        </div>
      )}
      {aviso && <p className={`pl-7 text-xs ${aviso.ok ? "text-emerald-700" : "text-amber-700"}`}>{aviso.texto}</p>}
    </li>
  );
}

/* =========================================================
   FICHA DE UN LEAD
========================================================= */
/** Título sugerido de la próxima acción, si el ejecutivo no escribe uno. */
const TITULO_SUGERIDO = {
  llamada: (c) => `Llamar a ${c}`, whatsapp: (c) => `Escribir por WhatsApp a ${c}`,
  visita: (c) => `Visita de ${c} a la sucursal`, otro: (c) => `Seguimiento de ${c}`,
};

/**
 * Seguimiento del lead en una sola tarjeta: 1) qué hiciste (un contacto que ya ocurrió, o una nota) y 2) qué sigue (la próxima
 * acción con fecha, que va a la Agenda). Cualquiera de las dos puede quedar vacía; un solo botón guarda ambas.
 */
function Seguimiento({ api, lead, cliente, accion }) {
  const nombre = (cliente && cliente.nombre) || "el cliente";
  const [hecho, setHecho] = useState(""); // "" (nada) | llamada | whatsapp | visita | nota
  const [detalle, setDetalle] = useState("");
  const [conSigue, setConSigue] = useState(true);
  const [tipo, setTipo] = useState("llamada");
  const [titulo, setTitulo] = useState("");
  const [cuando, setCuando] = useState(aInputFecha(enDias(1)));
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const tituloFinal = titulo.trim() || TITULO_SUGERIDO[tipo](nombre);

  const guardar = async () => {
    setError(""); setAviso(null);
    if (!hecho && !conSigue) { setError("Indica qué hiciste, qué sigue o ambas cosas."); return; }
    if (hecho === "nota" && !detalle.trim()) { setError("Escribe la nota."); return; }
    if (conSigue) {
      const v = validarTarea({ titulo: tituloFinal, tipo, venceEn: cuando });
      if (!v.ok) { setError(mensajeError({ message: v.error })); return; }
    }
    setOcupado(true);
    await accion(async () => {
      let r = null;
      if (hecho) r = await api("leads.nota", { id: lead.id, tipo: hecho, detalle });
      let inv = null;
      if (conSigue) {
        const t = await api("tareas.create", { leadId: lead.id, titulo: tituloFinal, tipo, venceEn: new Date(cuando).toISOString() });
        inv = mensajeInvitacion(t && t.invitacion);
      }
      setAviso(inv || { ok: true, texto: hecho && conSigue ? "Guardado: quedó en el historial y la próxima acción en la Agenda." : hecho ? "Guardado en el historial." : "Próxima acción agendada." });
      setHecho(""); setDetalle(""); setTitulo(""); setCuando(aInputFecha(enDias(1))); setConSigue(true);
      // Con la próxima acción ya agendada no hace falta volver a preguntar «¿cuál es el siguiente paso?».
      return conSigue ? { ...(r || {}), pedirProximaAccion: false } : r;
    });
    setOcupado(false);
  };

  return (
    <div className="bg-white border border-stone-200 p-4 flex flex-col gap-3">
      <p className="text-sm font-medium text-stone-800">Seguimiento</p>

      <div className="flex flex-col gap-2">
        <p className="text-xs uppercase tracking-wide text-stone-500">1. ¿Qué hiciste? <span className="normal-case tracking-normal text-stone-400">(un contacto que ya ocurrió o una nota; opcional)</span></p>
        <div className="flex flex-wrap gap-2">
          {[{ id: "", nombre: "Nada por ahora" }, ...TIPOS_CONTACTO].map((t) => (
            <button key={t.id || "nada"} type="button" onClick={() => setHecho(t.id)} className={`px-3 py-1.5 text-sm border ${hecho === t.id ? "bg-stone-900 text-white border-stone-900" : "border-stone-300 bg-white text-stone-700"}`}>{t.nombre}</button>
          ))}
        </div>
        {hecho && <textarea rows={2} value={detalle} onChange={(e) => setDetalle(e.target.value)} placeholder={hecho === "nota" ? "Escribe la nota…" : "¿Qué se habló? (opcional)"} className={INPUT} />}
        {hecho && hecho !== "nota" && lead.etapa === "nuevo" && <p className="text-xs text-stone-500">El primer contacto pasa el lead a «Contactado».</p>}
      </div>

      <div className="flex flex-col gap-2 border-t border-stone-100 pt-3">
        <label className="flex items-center gap-2 text-xs uppercase tracking-wide text-stone-500">
          <input type="checkbox" checked={conSigue} onChange={(e) => setConSigue(e.target.checked)} /> 2. ¿Qué sigue? <span className="normal-case tracking-normal text-stone-400">(la próxima acción, va a la Agenda)</span>
        </label>
        {conSigue && (
          <>
            <div className="flex flex-col md:flex-row gap-2">
              <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={`${INPUT} md:w-52`}>{TIPOS_TAREA.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select>
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={TITULO_SUGERIDO[tipo](nombre)} className={INPUT} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input type="datetime-local" value={cuando} onChange={(e) => setCuando(e.target.value)} className={`${INPUT} md:w-60`} />
              <button type="button" onClick={() => setCuando(aInputFecha(enDias(0, new Date().getHours() + 2)))} className={BTN}>En 2 h</button>
              <button type="button" onClick={() => setCuando(aInputFecha(enDias(1)))} className={BTN}>Mañana</button>
              <button type="button" onClick={() => setCuando(aInputFecha(enDias(3)))} className={BTN}>En 3 días</button>
              <button type="button" onClick={() => setCuando(aInputFecha(enDias(7)))} className={BTN}>En 1 semana</button>
            </div>
            {tipo === "visita" && <p className="text-xs text-stone-500">Al agendar una visita, el cliente recibe la invitación en su calendario (Google Calendar, Outlook o Apple).</p>}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={guardar} disabled={ocupado} className={BTN_AMBAR}>{ocupado ? "Guardando…" : "Guardar"}</button>
        {aviso && <p className={`text-sm ${aviso.ok ? "text-emerald-700" : "text-amber-700"}`}>{aviso.texto}</p>}
        {error && <p className="text-sm text-rose-600">{error}</p>}
      </div>
    </div>
  );
}

function LeadFicha({ api, leadId, catalogos, onCerrar, onCambio, onEditar }) {
  const { cargando, error, datos, recargar } = useCarga(() => api("leads.get", { id: leadId }), [api, leadId]);
  const [equipo, setEquipo] = useState([]);
  const [msg, setMsg] = useState("");
  const [motivo, setMotivo] = useState("");
  const [pidePerdida, setPidePerdida] = useState(false);
  const [siguiente, setSiguiente] = useState(false);
  const [operacion, setOperacion] = useState(""); // oferta elegida en un lead de compra o consignación: "" | compra | consignacion

  const puedeAsignar = datos && datos.puedeEditar && catalogos.puedeAsignar;
  useEffect(() => {
    if (!catalogos.puedeAsignar) return;
    api("equipo").then((r) => setEquipo(r.equipo)).catch(() => {});
  }, [api, catalogos.puedeAsignar]);

  if (cargando && !datos) return <Modal titulo="Lead" onCerrar={onCerrar}><Cargando /></Modal>;
  if (error && !datos) return <Modal titulo="Lead" onCerrar={onCerrar}><Aviso>{error}</Aviso></Modal>;
  const { lead, cliente, vehiculo, asignado, eventos, tareas, puedeEditar } = datos;
  const cerrado = lead.etapa === "ganado" || lead.etapa === "perdido";
  const tipoLead = lead.tipo || "venta";
  const esVenta = tipoLead === "venta";
  const deCanal = solicitudDeCanal(lead);
  const ofrecido = lead.vehiculo_ofrecido || {};

  const accion = async (fn) => { setMsg(""); try { const r = await fn(); await recargar(); onCambio(); if (r && r.pedirProximaAccion) setSiguiente(true); } catch (e) { setMsg(mensajeError(e)); } };
  const mover = (etapa) => {
    if (etapa === "perdido") { setPidePerdida(true); return; }
    accion(() => api("leads.mover", { id: lead.id, etapa }));
  };
  const pp = lead.parte_pago || {};
  const fin = lead.financiamiento || {};

  return (
    <Modal titulo={cliente ? cliente.nombre : "Lead"} onCerrar={onCerrar} ancho="max-w-3xl">
      {msg && <Aviso>{msg}</Aviso>}
      {siguiente && <ProximaAccionModal api={api} leadId={lead.id} cliente={cliente ? cliente.nombre : "el cliente"} onCerrar={() => setSiguiente(false)} onAgendada={async () => { await recargar(); onCambio(); }} />}

      <div className="bg-white border border-stone-200 p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-xs px-2 py-1 border-t-2 bg-stone-100 ${COLOR_ETAPA[lead.etapa] || ""}`}>{etapaDeOperacion(tipoLead, lead.etapa, etapaNombre(lead.etapa))}</span>
          {!esVenta && <span className="text-xs px-2 py-1 bg-stone-900 text-white">{tipoLeadNombre(tipoLead).split(" (")[0]}</span>}
          {lead.motivo_perdida && <span className="text-xs text-stone-500">Motivo: {lead.motivo_perdida}</span>}
          <span className="text-xs text-stone-500">· Asignado a {asignado ? asignado.nombre : "nadie"}</span>
          {lead.fuente && <span className="text-xs text-stone-500">· Fuente: {lead.fuente}</span>}
          {datos.campania && <span className="text-xs text-stone-500">· Campaña: {datos.campania.nombre}</span>}
          {puedeEditar && <button onClick={onEditar} title={deCanal ? "Aquí completas los datos del cliente; el vehículo que declaró por el sitio web no se edita" : ""} className={`${BTN} ml-auto`}>Editar datos</button>}
        </div>
        {cliente && (
          <div className="flex flex-wrap gap-2 text-sm">
            {cliente.telefono && <a href={`tel:${cliente.telefono}`} className={BTN}>📞 {cliente.telefono}</a>}
            {cliente.telefono && <a href={`https://wa.me/${waNumero(cliente.telefono)}`} target="_blank" rel="noreferrer" className={BTN}>WhatsApp</a>}
            {cliente.email && <a href={`mailto:${cliente.email}`} className={BTN}>✉ {cliente.email}</a>}
            {cliente.rut && <span className="px-3 py-1.5 text-sm text-stone-500">RUT {cliente.rut}</span>}
            {(cliente.direccion || cliente.comuna) && <span className="px-3 py-1.5 text-sm text-stone-500">📍 {[cliente.direccion, cliente.comuna].filter(Boolean).join(", ")}</span>}
          </div>
        )}
        {!esVenta && (
          <div className="text-sm"><p className="text-xs uppercase tracking-wide text-stone-400">Vehículo que {tipoLead === "compra" ? "ofrece vender" : "deja en consignación"}</p>
            <p className="text-stone-800">{ofrecido.marca ? `${ofrecido.marca} ${ofrecido.modelo || ""} ${ofrecido.anio || ""}`.trim() : "Sin datos"}</p>
            <p className="text-xs text-stone-500">{ofrecido.patente ? `${ofrecido.patente} · ` : ""}{ofrecido.km != null ? `${Number(ofrecido.km).toLocaleString("es-CL")} km` : ""}{ofrecido.transmision ? ` · ${ofrecido.transmision}` : ""}</p></div>
        )}
        {!esVenta && <DatosDelDueno o={ofrecido} />}
        <div className={`${esVenta ? "" : "hidden"} grid grid-cols-1 md:grid-cols-3 gap-3 text-sm`}>
          <div><p className="text-xs uppercase tracking-wide text-stone-400">Vehículo de interés</p>
            <p className="text-stone-800">{vehiculo ? `${vehiculo.marca} ${vehiculo.modelo} ${vehiculo.anio} · ${vehiculo.patente}` : lead.vehiculo_interes || "—"}</p>
            {vehiculo && <p className="text-xs text-stone-500">Precio de lista {clp(vehiculo.precio_lista)}</p>}</div>
          <div><p className="text-xs uppercase tracking-wide text-stone-400">Parte de pago</p>
            <p className="text-stone-800">{pp.tiene ? `${pp.marca || ""} ${pp.modelo || ""} ${pp.anio || ""}`.trim() || "Sí" : "No"}</p>
            {pp.tiene && <p className="text-xs text-stone-500">{pp.patente ? `${pp.patente} · ` : ""}{pp.km != null ? `${Number(pp.km).toLocaleString("es-CL")} km · ` : ""}{pp.valor != null ? `valor ${clp(pp.valor)}` : ""}</p>}</div>
          <div><p className="text-xs uppercase tracking-wide text-stone-400">Financiamiento</p>
            <p className="text-stone-800">{fin.quiere ? `Pie ${clp(fin.pie)}${fin.banco ? ` · ${fin.banco}` : ""}` : "No"}</p>
            {fin.quiere && <p className="text-xs text-stone-500">{(ESTADOS_FINANCIAMIENTO.find((e) => e.id === fin.estado) || {}).nombre}</p>}</div>
          {esVenta && pp.tiene && <div className="col-span-full"><DatosDelDueno o={pp} /></div>}
        </div>
        {lead.notas && <p className="text-sm text-stone-600 border-t border-stone-100 pt-2">{lead.notas}</p>}
      </div>

      <SeccionWhatsapp api={api} leadId={lead.id} onCambio={onCambio} />
      {esVenta && <SeccionCotizaciones api={api} lead={lead} datos={datos} catalogos={catalogos} avisar={setMsg} onCambio={async () => { await recargar(); onCambio(); }} />}
      {esVenta && <SeccionTasacion api={api} lead={lead} datos={datos} catalogos={catalogos} avisar={setMsg} onCambio={async () => { await recargar(); onCambio(); }} />}
      {tipoLead === "compra" && <SeccionCompra api={api} lead={lead} datos={datos} operacion={operacion} setOperacion={setOperacion} avisar={setMsg} onCambio={async () => { await recargar(); onCambio(); }} />}
      {tipoLead === "consignacion" && <SeccionConsignacion api={api} lead={lead} datos={datos} operacion={operacion} setOperacion={setOperacion} avisar={setMsg} onCambio={async () => { await recargar(); onCambio(); }} />}
      {(puedeEditar || catalogos.veTodo) && (
        <SeccionInspeccion api={api} origen={{ tipo: "lead", id: lead.id }} permitirPedir={!esVenta} cerrado={lead.etapa === "ganado" || lead.etapa === "perdido" || !puedeEditar}
          vehiculo={!esVenta ? ofrecido : pp.tiene && pp.patente ? { patente: pp.patente, marca: pp.marca, modelo: pp.modelo, anio: pp.anio, km: pp.km } : vehiculo ? { patente: vehiculo.patente, marca: vehiculo.marca, modelo: vehiculo.modelo, anio: vehiculo.anio, km: vehiculo.km } : {}} />
      )}
      <SeccionValidacion api={api} origen={{ tipo: "lead", id: lead.id }} titulo="Validación de documentos de la venta" version={datos.cierres.length} />
      {esVenta && <SeccionCierres api={api} lead={lead} datos={datos} catalogos={catalogos} avisar={setMsg} onCambio={async () => { await recargar(); onCambio(); }} />}

      {puedeEditar && (
        <div className="bg-white border border-stone-200 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <Campo etiqueta="Mover a la etapa" className="md:w-56" ayuda={lead.etapa === "cotizado" || lead.etapa === "reservado" ? "Cotizado y Reservado cambian solos al cotizar o reservar." : ""}>
              <select value={lead.etapa} onChange={(e) => mover(e.target.value)} className={INPUT} disabled={cerrado && !catalogos.puedeAsignar}>
                {ETAPAS.filter((e) => (e.disponible && !e.automatica) || e.id === lead.etapa).map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
              </select>
            </Campo>
            {puedeAsignar && (
              <Campo etiqueta="Reasignar a" className="md:w-64">
                <select value="" onChange={(e) => e.target.value && accion(() => api("leads.reasignar", { id: lead.id, asignarA: e.target.value }))} className={INPUT}>
                  <option value="">Elegir persona…</option>
                  <option value="auto">Reparto automático</option>
                  {equipo.filter((p) => !asignado || p.id !== asignado.id).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
              </Campo>
            )}
          </div>
          {pidePerdida && (
            <div className="border border-amber-300 bg-amber-50 p-3 flex flex-wrap items-end gap-3">
              <Campo etiqueta="¿Por qué se pierde?" className="md:w-72">
                <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT}>
                  <option value="">Elegir motivo…</option>{catalogos.motivos_perdida.map((m) => <option key={m}>{m}</option>)}
                </select>
              </Campo>
              <button disabled={!motivo} onClick={() => accion(async () => { await api("leads.mover", { id: lead.id, etapa: "perdido", motivo }); setPidePerdida(false); setMotivo(""); })} className={BTN_PRIMARIO}>Marcar como perdido</button>
              <button onClick={() => setPidePerdida(false)} className={BTN}>Cancelar</button>
            </div>
          )}
        </div>
      )}

      {puedeEditar && <Seguimiento api={api} lead={lead} cliente={cliente} accion={accion} />}

      {tareas.length > 0 && (
        <div className="bg-white border border-stone-200 p-4">
          <p className="text-sm text-stone-700 mb-2">Tareas</p>
          <ul className="flex flex-col gap-1">
            {tareas.map((t) => <TareaFila key={t.id} api={api} t={t} puedeEditar={puedeEditar} accion={accion} clienteConCorreo={!!(cliente && cliente.email)} />)}
          </ul>
        </div>
      )}

      <div className="bg-white border border-stone-200 p-4">
        <p className="text-sm text-stone-700 mb-2">Historial</p>
        <ul className="flex flex-col gap-2">
          {eventos.length === 0 && <li className="text-sm text-stone-500">Sin movimientos todavía.</li>}
          {eventos.map((e) => (
            <li key={e.id} className="text-sm border-l-2 border-stone-200 pl-3">
              <p className="text-stone-800"><span className="text-[10px] uppercase tracking-wide text-stone-400 mr-2">{(TIPOS_CONTACTO.find((t) => t.id === e.tipo) || { nombre: { etapa: "Etapa", asignacion: "Asignación", cotizacion: "Cotización", reserva: "Reserva" }[e.tipo] || "Creado" }).nombre}</span>{e.detalle}</p>
              <p className="text-xs text-stone-400">{e.usuario_nombre || "Sistema"} · {fechaHora(e.creado_en)}</p>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/* =========================================================
   NUEVO LEAD / EDITAR LEAD
========================================================= */
const LEAD_VACIO = { vehiculoId: "", vehiculoInteres: "", fuente: "", campaniaId: "", notas: "", tienePP: false, pp: { patente: "", marca: "", modelo: "", anio: "", km: "", valor: "" }, quiereFin: false, fin: { pie: "", banco: "", estado: "por_evaluar" } };

function FormLead({ api, catalogos, lead, onCerrar, onGuardado }) {
  const editando = !!lead;
  const { datos: inv } = useCarga(() => api("inventario.list"), [api]);
  const [equipo, setEquipo] = useState([]);
  const [asignarA, setAsignarA] = useState("auto");
  const [buscar, setBuscar] = useState("");
  const [coincidencias, setCoincidencias] = useState([]);
  const [cliente, setCliente] = useState({ nombre: "", rut: "", telefono: "", email: "", direccion: "", comuna: "" });
  // Al editar: los datos del cliente del lead. Las solicitudes que llegaron solas por el sitio web solo permiten completar al cliente.
  const clienteActual = lead && lead.cliente;
  const soloCliente = !!lead && solicitudDeCanal(lead);
  const [clienteEd, setClienteEd] = useState(() => (clienteActual ? { nombre: clienteActual.nombre || "", rut: clienteActual.rut || "", telefono: clienteActual.telefono || "", email: clienteActual.email || "", direccion: clienteActual.direccion || "", comuna: clienteActual.comuna || "" } : null));
  const [elegido, setElegido] = useState(null);
  const [correoElegido, setCorreoElegido] = useState("");
  const tiposLead = catalogos.tiposLead && catalogos.tiposLead.length ? catalogos.tiposLead : ["venta"];
  const [tipo, setTipo] = useState(lead ? lead.tipo || "venta" : tiposLead[0]);
  const [vo, setVo] = useState(() => aVehiculoForm(lead ? lead.vehiculo_ofrecido : null));
  const [f, setF] = useState(() => {
    if (!lead) return LEAD_VACIO;
    const pp = lead.parte_pago || {}; const fin = lead.financiamiento || {};
    return {
      vehiculoId: lead.vehiculo_id || "", vehiculoInteres: lead.vehiculo_interes || "", fuente: lead.fuente || "", campaniaId: lead.campania_id || "", notas: lead.notas || "",
      tienePP: !!pp.tiene, pp: { patente: pp.patente || "", marca: pp.marca || "", modelo: pp.modelo || "", anio: pp.anio ?? "", km: pp.km ?? "", valor: pp.valor ?? "" },
      quiereFin: !!fin.quiere, fin: { pie: fin.pie ?? "", banco: fin.banco || "", estado: fin.estado || "por_evaluar" },
    };
  });
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => { if (catalogos.puedeAsignar && !editando) api("equipo").then((r) => setEquipo(r.equipo)).catch(() => {}); }, [api, catalogos.puedeAsignar, editando]);
  useEffect(() => {
    if (editando || buscar.trim().length < 2) { setCoincidencias([]); return undefined; }
    const t = setTimeout(() => api("clientes.list", { q: buscar }).then((r) => setCoincidencias(r.clientes.slice(0, 5))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [api, buscar, editando]);

  const datosLead = () => (tipo !== "venta" ? {
    tipo, vehiculoOfrecido: vo, fuente: f.fuente, campaniaId: f.campaniaId || "", notas: f.notas, parteDePago: { tiene: false }, financiamiento: { quiere: false },
  } : {
    tipo: "venta", vehiculoId: f.vehiculoId || null, vehiculoInteres: f.vehiculoId ? "" : f.vehiculoInteres, fuente: f.fuente, campaniaId: f.campaniaId || "", notas: f.notas,
    parteDePago: f.tienePP ? { tiene: true, ...f.pp } : { tiene: false },
    financiamiento: f.quiereFin ? { quiere: true, ...f.fin } : { quiere: false },
  });

  const guardar = async () => {
    setError("");
    const v = validarLead(datosLead());
    if (!v.ok) { setError(mensajeError({ message: v.error })); return; }
    if (tipo !== "venta") { const o = validarVehiculoOfrecido(vo); if (!o.ok) { setError(mensajeError({ message: o.error })); return; } }
    // El correo del cliente es obligatorio: con él recibe la invitación de calendario de sus visitas.
    if (!editando && !elegido) {
      const c = validarCliente(cliente, { exigirCorreo: true });
      if (!c.ok) { setError(mensajeError({ message: c.error })); return; }
    }
    if (!editando && elegido && !elegido.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoElegido.trim())) { setError(mensajeError({ message: correoElegido.trim() ? "email_invalido" : "correo_requerido" })); return; }
    if (editando && clienteEd) {
      const c = validarCliente(clienteEd, { exigirCorreo: true });
      if (!c.ok) { setError(mensajeError({ message: c.error })); return; }
    }
    setGuardando(true);
    try {
      if (editando && clienteEd && clienteActual) await api("clientes.save", { id: clienteActual.id, datos: clienteEd, exigirCorreo: true });
      if (editando && soloCliente) { onGuardado(); setGuardando(false); return; }
      if (editando) await api("leads.update", { id: lead.id, lead: datosLead() });
      else await api("leads.create", { cliente: elegido ? { id: elegido.id } : cliente, correoCliente: elegido && !elegido.email ? correoElegido.trim() : undefined, exigirCorreo: true, lead: datosLead(), asignarA: catalogos.puedeAsignar ? asignarA : undefined });
      onGuardado();
    } catch (e) { setError(mensajeError(e)); }
    setGuardando(false);
  };

  const disponibles = inv ? inv.vehiculos.filter((v) => v.estado === "disponible" || v.id === f.vehiculoId) : [];

  return (
    <Modal titulo={editando ? "Editar lead" : `Nuevo lead de ${tipo === "venta" ? "venta" : tipo === "compra" ? "compra" : "consignación"}`} onCerrar={onCerrar} ancho="max-w-3xl">
      {!editando && tiposLead.length > 1 && (
        <Campo etiqueta="¿Qué quiere el cliente?">
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={INPUT}>{TIPOS_LEAD.filter((t) => tiposLead.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{{ venta: "Comprarnos un vehículo", compra: "Vendernos su vehículo", consignacion: "Dejarnos su vehículo en consignación" }[t.id]}</option>)}</select>
        </Campo>
      )}
      {!editando && (
        <Tarjeta titulo="Cliente">
          {elegido ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="flex-1"><strong>{elegido.nombre}</strong> · {elegido.telefono || elegido.email}</span>
              <button onClick={() => { setElegido(null); setCorreoElegido(""); }} className={BTN}>Cambiar</button>
            </div>
          ) : null}
          {elegido && !elegido.email && (
            <Campo etiqueta="Correo del cliente *" ayuda="Este cliente no tiene correo: agrégalo para enviarle la invitación de sus visitas.">
              <input type="email" value={correoElegido} onChange={(e) => setCorreoElegido(e.target.value)} className={INPUT} />
            </Campo>
          )}
          {!elegido && (
            <>
              <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="¿Ya es cliente? Busca por nombre, RUT o teléfono" className={`${INPUT} mb-2`} />
              {coincidencias.length > 0 && (
                <ul className="border border-stone-200 mb-3">
                  {coincidencias.map((c) => (
                    <li key={c.id}><button onClick={() => { setElegido(c); setBuscar(""); }} className="w-full text-left px-3 py-2 text-sm hover:bg-amber-50 border-b border-stone-100">{c.nombre} <span className="text-stone-500">· {c.telefono || c.email}{c.rut ? ` · ${c.rut}` : ""}</span></button></li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-stone-500 mb-2">Si no existe, completa sus datos:</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Campo etiqueta="Nombre completo"><input value={cliente.nombre} onChange={(e) => setCliente({ ...cliente, nombre: e.target.value })} className={INPUT} /></Campo>
                <Campo etiqueta="RUT (opcional)"><input value={cliente.rut} onChange={(e) => setCliente({ ...cliente, rut: e.target.value })} className={`${INPUT} font-mono`} /></Campo>
                <Campo etiqueta="Teléfono"><input value={cliente.telefono} onChange={(e) => setCliente({ ...cliente, telefono: e.target.value })} className={INPUT} placeholder="+56 9 1234 5678" /></Campo>
                <Campo etiqueta="Correo *"><input type="email" value={cliente.email} onChange={(e) => setCliente({ ...cliente, email: e.target.value })} className={INPUT} /></Campo>
                <Campo etiqueta="Dirección (opcional)"><input value={cliente.direccion} maxLength={160} onChange={(e) => setCliente({ ...cliente, direccion: e.target.value })} className={INPUT} /></Campo>
                <Campo etiqueta="Comuna (opcional)">
                  <select value={cliente.comuna} onChange={(e) => setCliente({ ...cliente, comuna: e.target.value })} className={INPUT}>
                    <option value="">Elige la comuna…</option>{COMUNAS_CHILE.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </Campo>
              </div>
            </>
          )}
        </Tarjeta>
      )}

      {editando && clienteEd && (
        <Tarjeta titulo="Datos del cliente" ayuda="Completa toda la información del cliente: se usa en la cotización, el cierre, los contratos y la nota de venta.">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Campo etiqueta="Nombre completo *"><input value={clienteEd.nombre} onChange={(e) => setClienteEd({ ...clienteEd, nombre: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="RUT"><input value={clienteEd.rut} onChange={(e) => setClienteEd({ ...clienteEd, rut: e.target.value })} className={`${INPUT} font-mono`} /></Campo>
            <Campo etiqueta="Teléfono"><input value={clienteEd.telefono} onChange={(e) => setClienteEd({ ...clienteEd, telefono: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Correo *"><input type="email" value={clienteEd.email} onChange={(e) => setClienteEd({ ...clienteEd, email: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Dirección"><input value={clienteEd.direccion} maxLength={160} placeholder="Calle y número, depto." onChange={(e) => setClienteEd({ ...clienteEd, direccion: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Comuna">
              <select value={clienteEd.comuna} onChange={(e) => setClienteEd({ ...clienteEd, comuna: e.target.value })} className={INPUT}>
                <option value="">Elige la comuna…</option>
                {clienteEd.comuna && !COMUNAS_CHILE.includes(clienteEd.comuna) && <option value={clienteEd.comuna}>{clienteEd.comuna}</option>}
                {COMUNAS_CHILE.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </Campo>
          </div>
          {soloCliente && <p className="text-xs text-stone-500 mt-2">Esta solicitud llegó por el sitio web: el vehículo y las condiciones que declaró el cliente no se editan; aquí solo completas sus datos.</p>}
        </Tarjeta>
      )}

      {!soloCliente && (
        <>
      <Tarjeta titulo="Interés">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {tipo === "venta" && <Campo etiqueta="Vehículo del inventario">
            <select value={f.vehiculoId} onChange={(e) => set("vehiculoId", e.target.value)} className={INPUT}>
              <option value="">Ninguno / no está en el inventario</option>
              {disponibles.map((v) => <option key={v.id} value={v.id}>{v.marca} {v.modelo} {v.anio} · {v.patente} · {clp(v.precio_lista)}</option>)}
            </select>
          </Campo>}
          {tipo === "venta" && !f.vehiculoId && <Campo etiqueta="¿Qué busca? (texto libre)"><input value={f.vehiculoInteres} onChange={(e) => set("vehiculoInteres", e.target.value)} className={INPUT} placeholder="Ej.: SUV automática hasta $12.000.000" /></Campo>}
          <Campo etiqueta="Fuente">
            <select value={f.fuente} onChange={(e) => set("fuente", e.target.value)} className={INPUT}>
              <option value="">—</option>{catalogos.fuentes_lead.map((x) => <option key={x}>{x}</option>)}
            </select>
          </Campo>
          {(catalogos.campanias || []).length > 0 && (
            <Campo etiqueta="Campaña (opcional)" ayuda="Si el cliente llegó por una campaña de Marketing.">
              <select value={f.campaniaId} onChange={(e) => set("campaniaId", e.target.value)} className={INPUT}>
                <option value="">—</option>{catalogos.campanias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                {f.campaniaId && !catalogos.campanias.some((c) => c.id === f.campaniaId) && <option value={f.campaniaId}>(campaña ya asignada)</option>}
              </select>
            </Campo>
          )}
          {!editando && catalogos.puedeAsignar && (
            <Campo etiqueta="Asignar a">
              <select value={asignarA} onChange={(e) => setAsignarA(e.target.value)} className={INPUT}>
                <option value="auto">Reparto automático (rotativo)</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </Campo>
          )}
        </div>
      </Tarjeta>

      {tipo !== "venta" && <Tarjeta titulo={tipo === "compra" ? "Vehículo que el cliente quiere vendernos" : "Vehículo que deja en consignación"} ayuda="Patente, marca, modelo, año y kilometraje son obligatorios."><CamposVehiculo v={vo} set={setVo} /><CamposCondiciones v={vo} set={setVo} /></Tarjeta>}
      {tipo === "venta" && <Tarjeta>
        <label className="flex items-center gap-2 text-sm text-stone-800"><input type="checkbox" checked={f.tienePP} onChange={(e) => set("tienePP", e.target.checked)} /> Entrega un vehículo en parte de pago</label>
        {f.tienePP && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-3">
            <Campo etiqueta="Patente"><input value={f.pp.patente} onChange={(e) => set("pp", { ...f.pp, patente: e.target.value.toUpperCase() })} className={`${INPUT} font-mono`} /></Campo>
            <Campo etiqueta="Marca"><input value={f.pp.marca} onChange={(e) => set("pp", { ...f.pp, marca: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Modelo"><input value={f.pp.modelo} onChange={(e) => set("pp", { ...f.pp, modelo: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Año"><input type="number" value={f.pp.anio} onChange={(e) => set("pp", { ...f.pp, anio: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Kilometraje"><input type="number" value={f.pp.km} onChange={(e) => set("pp", { ...f.pp, km: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Valor estimado ($)"><InputDinero value={f.pp.valor} onChange={(e) => set("pp", { ...f.pp, valor: e.target.value })} className={INPUT} /></Campo>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm text-stone-800 mt-4"><input type="checkbox" checked={f.quiereFin} onChange={(e) => set("quiereFin", e.target.checked)} /> Necesita financiamiento</label>
        {f.quiereFin && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
            <Campo etiqueta="Pie ($)"><InputDinero value={f.fin.pie} onChange={(e) => set("fin", { ...f.fin, pie: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Banco / financiera"><input value={f.fin.banco} onChange={(e) => set("fin", { ...f.fin, banco: e.target.value })} className={INPUT} /></Campo>
            <Campo etiqueta="Estado de la evaluación">
              <select value={f.fin.estado} onChange={(e) => set("fin", { ...f.fin, estado: e.target.value })} className={INPUT}>{ESTADOS_FINANCIAMIENTO.filter((e) => e.id !== "no_aplica").map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
            </Campo>
          </div>
        )}
      </Tarjeta>}

      <Campo etiqueta="Notas"><textarea rows={2} value={f.notas} onChange={(e) => set("notas", e.target.value)} className={INPUT} /></Campo>
        </>
      )}
      {error && <Aviso>{error}</Aviso>}
      <div className="flex gap-2">
        <button onClick={guardar} disabled={guardando} className={BTN_PRIMARIO}>{guardando ? "Guardando…" : editando ? "Guardar cambios" : "Crear lead"}</button>
        <button onClick={onCerrar} className={BTN}>Cancelar</button>
      </div>
    </Modal>
  );
}

/* =========================================================
   EMBUDO EN COLUMNAS (KANBAN)
========================================================= */
const SEMAFORO = { verde: "bg-emerald-100 text-emerald-800", ambar: "bg-amber-100 text-amber-800", rojo: "bg-rose-100 text-rose-800" };
const TIPO_ICONO = { venta: "🚗", compra: "🏷️", consignacion: "🤝" };

function TarjetaLead({ lead, cliente, vehiculo, asignado, marca = {}, proxima, mostrarAsignado, onAbrir, onMover, onAccion, puedeMover }) {
  const tipo = lead.tipo || "venta";
  const sinContacto = lead.etapa === "nuevo" && !lead.ultimo_contacto;
  const abierto = lead.etapa !== "ganado" && lead.etapa !== "perdido";
  const dias = diasEnEtapa(lead);
  const semaforo = abierto ? colorDeAntiguedad(dias) : "verde";
  const ofr = lead.vehiculo_ofrecido || {};
  const vehTexto = tipo === "venta" ? (vehiculo ? `${vehiculo.marca} ${vehiculo.modelo} ${vehiculo.anio}` : lead.vehiculo_interes || "") : (ofr.marca ? `${ofr.marca} ${ofr.modelo || ""} ${ofr.anio || ""}`.trim() : "");
  const monto = tipo === "venta" ? (vehiculo && Number(vehiculo.precio_lista)) : Number(ofr.precioEsperado);
  const tel = cliente && cliente.telefono;
  const parar = (fn) => (e) => { e.stopPropagation(); fn(e); };
  return (
    <div draggable={puedeMover} onDragStart={(e) => { e.dataTransfer.setData("text/plain", lead.id); e.dataTransfer.effectAllowed = "move"; }}
      className="bg-white border border-stone-200 rounded-xl p-3 text-sm cursor-pointer hover:border-amber-400 hover:shadow-suave" onClick={onAbrir}>
      <div className="flex gap-2.5">
        {tipo === "venta" && vehiculo && vehiculo.fotos && vehiculo.fotos[0]
          ? <MiniaturaVehiculo vehiculoId={vehiculo.id} fotoId={vehiculo.fotos[0]} tam="w-12 h-12 rounded-lg overflow-hidden" />
          : <span className="w-12 h-12 shrink-0 rounded-lg bg-stone-100 flex items-center justify-center text-xl" aria-hidden="true">{TIPO_ICONO[tipo]}</span>}
        <div className="min-w-0 flex-1">
          <p className="font-medium text-stone-900 truncate">{cliente ? cliente.nombre : "Cliente"}</p>
          <p className="text-xs text-stone-500 truncate">{vehTexto || "Sin vehículo definido"}</p>
          {monto > 0 && <p className="text-xs font-semibold tabular-nums text-stone-800">{tipo !== "venta" ? "Espera " : ""}{clp(monto)}</p>}
        </div>
        {abierto && <span className={`self-start text-[11px] px-1.5 py-0.5 rounded-full whitespace-nowrap ${SEMAFORO[semaforo]}`} title="Tiempo en esta etapa">{dias === 0 ? "hoy" : `${dias} d`}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-2 text-[11px] text-stone-500">
        {marca.pendiente && <span className="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">Descuento por aprobar</span>}
        {marca.cierre_pendiente && <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">Venta por aprobar</span>}
        {marca.reserva_vence_en && <span className="bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded">Reserva {textoVencimiento(marca.reserva_vence_en)}</span>}
        {sinContacto && <span className="bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded">Por atender</span>}
        {lead.fuente && <span className="bg-stone-100 px-1.5 py-0.5 rounded">{lead.fuente}</span>}
        {mostrarAsignado && <span className={asignado ? "text-stone-700" : "text-rose-600 font-medium"}>{asignado ? asignado.nombre : "Sin asignar"}</span>}
      </div>

      {abierto && (
        <p className={`mt-2 text-xs truncate ${proxima ? (new Date(proxima.vence_en) < new Date() ? "text-orange-700 font-medium" : "text-stone-600") : "text-violet-700"}`}>
          {proxima ? `${new Date(proxima.vence_en) < new Date() ? "Venció: " : ""}${proxima.titulo} · ${cuandoTexto(proxima.vence_en)}` : "Sin próxima acción"}
        </p>
      )}

      {abierto && (
        <div className="flex flex-wrap items-center gap-1 mt-2" onClick={(e) => e.stopPropagation()}>
          {tel && <a href={`tel:${tel}`} onClick={parar(() => onAccion("llamada"))} className="px-2 py-1 text-xs border border-stone-200 rounded-lg hover:bg-stone-50" title="Llamar">📞</a>}
          {tel && <a href={`https://wa.me/${waNumero(tel)}`} target="_blank" rel="noreferrer" onClick={parar(() => onAccion("whatsapp"))} className="px-2 py-1 text-xs border border-stone-200 rounded-lg hover:bg-stone-50" title="WhatsApp">💬</a>}
          <button type="button" onClick={parar(() => onAccion("nota"))} className="px-2 py-1 text-xs border border-stone-200 rounded-lg hover:bg-stone-50" title="Registrar nota o contacto">📝</button>
          <button type="button" onClick={parar(() => onAccion("agendar"))} className="px-2 py-1 text-xs border border-stone-200 rounded-lg hover:bg-stone-50 ml-auto" title="Agendar la próxima acción">＋ Agendar</button>
          {puedeMover && <button type="button" onClick={parar(() => onAccion("perdido"))} className="px-2 py-1 text-xs border border-stone-200 rounded-lg hover:bg-rose-50 text-rose-700" title="Marcar como perdido (queda guardado, sale del tablero)">✕</button>}
        </div>
      )}
      {puedeMover && abierto && (
        <select value={lead.etapa} onClick={(e) => e.stopPropagation()} onChange={(e) => onMover(e.target.value)} className="md:hidden mt-2 w-full border border-stone-300 bg-white px-2 py-1 text-xs">
          {ETAPAS.filter((e) => (e.disponible && !e.automatica) || e.id === lead.etapa).map((e) => <option key={e.id} value={e.id}>{etapaDeOperacion(tipo, e.id, e.nombre)}</option>)}
        </select>
      )}
    </div>
  );
}

const TIPOS_TABLERO = [{ id: "venta", nombre: "Ventas" }, { id: "compra", nombre: "Compras" }, { id: "consignacion", nombre: "Consignaciones" }];

function Leads({ api, catalogos, abrirLead, version, onCambio }) {
  const [todos, setTodos] = useState(catalogos.puedeAsignar);
  const [conPerdidos, setConPerdidos] = useState(false);
  const { cargando, error, datos, recargar } = useCarga(() => api("leads.list", { todos, perdidos: conPerdidos }), [api, todos, version, conPerdidos]);
  const [form, setForm] = useState(false);
  const [msg, setMsg] = useState("");
  const [perdiendo, setPerdiendo] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [sobre, setSobre] = useState("");
  const [siguiente, setSiguiente] = useState(null);
  const [accion, setAccion] = useState(null); // { tipo: "llamada"|"whatsapp"|"nota"|"agendar", lead }
  const [tipoVista, setTipoVista] = useGuardado("tablero-tipo", "venta", ["venta", "compra", "consignacion"]);
  const [vista, setVista] = useGuardado("leads-vista", "tablero", ["tablero", "lista"]);

  const mapas = useMemo(() => {
    if (!datos) return {};
    return { c: new Map(datos.clientes.map((x) => [x.id, x])), v: new Map(datos.vehiculos.map((x) => [x.id, x])), u: new Map(datos.usuarios.map((x) => [x.id, x])) };
  }, [datos]);

  const mover = async (lead, etapa, motivoPerdida) => {
    setMsg("");
    if (etapa === lead.etapa) return;
    if (!ETAPAS.find((e) => e.id === etapa) || ETAPAS.find((e) => e.id === etapa && e.automatica) || ["tasacion", "contrato", "documentos"].includes(etapa)) {
      setMsg(`Esa etapa se mueve sola: ${ayudaDeEtapa(lead.tipo || "venta", etapa) || mensajeError({ message: "etapa_automatica" })}`);
      return;
    }
    if (etapa === "perdido" && !motivoPerdida) { setPerdiendo(lead); return; }
    try { const r = await api("leads.mover", { id: lead.id, etapa, motivo: motivoPerdida }); await recargar(); onCambio(); if (r && r.pedirProximaAccion) setSiguiente(lead); }
    catch (e) { setMsg(mensajeError(e)); }
  };

  if (cargando && !datos) return <Cargando />;
  if (error && !datos) return <Aviso>{error}</Aviso>;
  const conteo = { venta: 0, compra: 0, consignacion: 0 };
  for (const l of datos.leads) if (l.etapa !== "perdido") conteo[l.tipo || "venta"] = (conteo[l.tipo || "venta"] || 0) + 1;
  const tabs = TIPOS_TABLERO.filter((t) => conteo[t.id] > 0 || (catalogos.tiposLead || ["venta"]).includes(t.id) || t.id === tipoVista);
  const tipo = tabs.some((t) => t.id === tipoVista) ? tipoVista : (tabs[0] || TIPOS_TABLERO[0]).id;
  // Los perdidos quedan guardados, pero no se muestran en el tablero (se consultan en Lista → Perdidos).
  const delTipo = datos.leads.filter((l) => (l.tipo || "venta") === tipo && l.etapa !== "perdido");
  const columnas = etapasDeTipo(tipo, { conSeguimiento: delTipo.some((l) => l.etapa === "seguimiento") }).filter((id) => id !== "perdido");
  const proximas = datos.proximas || {};
  const filaAccion = (l) => ({ id: l.id, cliente: { nombre: (mapas.c.get(l.cliente_id) || {}).nombre || "Cliente" } });

  return (
    <>
      <Tarjeta>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => setForm(true)} className={BTN_AMBAR}>+ Nuevo lead</button>
          <div className="flex border border-stone-300 rounded-lg overflow-hidden">
            {[["tablero", "Tablero"], ["lista", "Lista"]].map(([id, nombre]) => (
              <button key={id} onClick={() => setVista(id)} className={`px-3 py-1.5 text-sm ${vista === id ? "bg-amber-500 text-stone-900 font-medium" : "bg-white text-stone-700"}`}>{nombre}</button>
            ))}
          </div>
          {vista === "tablero" && <div className="flex border border-stone-300 rounded-lg overflow-hidden">
            {tabs.map((t) => (
              <button key={t.id} onClick={() => setTipoVista(t.id)} className={`px-3 py-1.5 text-sm ${tipo === t.id ? "bg-stone-900 text-white" : "bg-white text-stone-700"}`}>{t.nombre} <span className="text-xs opacity-70">{conteo[t.id] || 0}</span></button>
            ))}
          </div>}
          {datos.veTodo && (
            <div className="flex border border-stone-300 rounded-lg overflow-hidden">
              <button onClick={() => setTodos(false)} className={`px-3 py-1.5 text-sm ${!todos ? "bg-stone-900 text-white" : "bg-white text-stone-700"}`}>Mis leads</button>
              <button onClick={() => setTodos(true)} className={`px-3 py-1.5 text-sm ${todos ? "bg-stone-900 text-white" : "bg-white text-stone-700"}`}>Todo el local</button>
            </div>
          )}
          {vista === "tablero" && <span className="text-xs text-stone-500 ml-auto">{delTipo.length} lead{delTipo.length === 1 ? "" : "s"} · arrastra una tarjeta para cambiar de etapa</span>}
        </div>
      </Tarjeta>
      {msg && <Aviso>{msg}</Aviso>}
      {vista === "lista" && <ListaLeads api={api} datos={datos} mapas={mapas} catalogos={catalogos} todos={todos} abrirLead={abrirLead} recargar={recargar} onCambio={onCambio} onPerdidos={setConPerdidos} />}
      {vista === "tablero" && <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto md:pb-3 items-start">
        {columnas.map((id) => {
          const leads = delTipo.filter((l) => l.etapa === id);
          const auto = (ETAPAS.find((e) => e.id === id) || {}).automatica || ["tasacion", "contrato", "documentos"].includes(id);
          const nombre = etapaDeOperacion(tipo, id, etapaNombre(id));
          return (
            <div key={id} className={`bg-stone-50 border border-stone-200 border-t-4 rounded-xl w-full md:w-[270px] md:shrink-0 xl:w-auto xl:flex-1 xl:shrink xl:min-w-[245px] ${COLOR_ETAPA[id]} ${sobre === id ? "ring-2 ring-amber-400" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setSobre(id); }} onDragLeave={() => setSobre("")}
              onDrop={(e) => { e.preventDefault(); setSobre(""); const lead = delTipo.find((l) => l.id === e.dataTransfer.getData("text/plain")); if (lead) mover(lead, id); }}>
              <div className="px-3 py-2 flex items-center justify-between gap-2" title={ayudaDeEtapa(tipo, id)}>
                <h3 className="text-sm font-medium text-stone-800 truncate">{nombre}{auto && <span className="ml-1.5 text-[10px] font-normal text-stone-400" aria-label="etapa automática">🔒 auto</span>}</h3>
                <span className="text-xs bg-white border border-stone-200 px-1.5 rounded-full">{leads.length}</span>
              </div>
              {auto && ayudaDeEtapa(tipo, id) && <p className="px-3 -mt-1 pb-1 text-[11px] text-stone-400">{ayudaDeEtapa(tipo, id)}</p>}
              <div className="px-2 pb-2 flex flex-col gap-2 min-h-[60px]">
                {leads.length === 0 && <p className="text-xs text-stone-400 px-1 py-3 text-center">Sin leads</p>}
                {leads.map((l) => (
                  <TarjetaLead key={l.id} lead={l} cliente={mapas.c.get(l.cliente_id)} vehiculo={mapas.v.get(l.vehiculo_id)} asignado={mapas.u.get(l.asignado_a)} marca={(datos.marcas || {})[l.id]} proxima={proximas[l.id]}
                    mostrarAsignado={todos} onAbrir={() => abrirLead(l.id)} onMover={(e) => mover(l, e)} onAccion={(t) => (t === "perdido" ? mover(l, "perdido") : setAccion({ tipo: t, lead: l }))} puedeMover />
                ))}
              </div>
            </div>
          );
        })}
      </div>}
      {vista === "tablero" && (
        <div className={`border-2 border-dashed rounded-xl px-4 py-3 text-sm text-center ${sobre === "perdido" ? "border-rose-400 bg-rose-50 text-rose-800" : "border-stone-300 text-stone-500"}`}
          onDragOver={(e) => { e.preventDefault(); setSobre("perdido"); }} onDragLeave={() => setSobre("")}
          onDrop={(e) => { e.preventDefault(); setSobre(""); const lead = delTipo.find((l) => l.id === e.dataTransfer.getData("text/plain")); if (lead) mover(lead, "perdido"); }}>
          Arrastra aquí un lead para marcarlo como perdido. Queda guardado (con su motivo y su historial) y sale del tablero; lo encuentras en Lista → Atención → «Perdidos (archivados)».
        </div>
      )}
      {vista === "tablero" && <p className="text-xs text-stone-500">Las etapas marcadas «auto» se mueven solas según lo que vas haciendo (cotizar, reservar, pedir una tasación, hacer una oferta, aprobar el cierre…). El número de color en cada tarjeta son los días que lleva en su etapa: verde, normal; ámbar desde 3 días; rojo desde 7.</p>}

      {perdiendo && (
        <Modal titulo="Marcar como perdido" onCerrar={() => { setPerdiendo(null); setMotivo(""); }} ancho="max-w-md">
          <Campo etiqueta="¿Por qué se pierde este lead?">
            <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT}><option value="">Elegir motivo…</option>{catalogos.motivos_perdida.map((m) => <option key={m}>{m}</option>)}</select>
          </Campo>
          <div className="flex gap-2">
            <button disabled={!motivo} onClick={async () => { const l = perdiendo; setPerdiendo(null); const m = motivo; setMotivo(""); await mover(l, "perdido", m); }} className={BTN_PRIMARIO}>Confirmar</button>
            <button onClick={() => { setPerdiendo(null); setMotivo(""); }} className={BTN}>Cancelar</button>
          </div>
        </Modal>
      )}
      {form && <FormLead api={api} catalogos={catalogos} onCerrar={() => setForm(false)} onGuardado={async () => { setForm(false); await recargar(); onCambio(); }} />}
      {siguiente && <ProximaAccionModal api={api} leadId={siguiente.id} cliente={(mapas.c.get(siguiente.cliente_id) || {}).nombre || "el cliente"} onCerrar={() => setSiguiente(null)} onAgendada={async () => { await recargar(); onCambio(); }} />}
      {accion && accion.tipo === "agendar" && <ProximaAccionModal api={api} leadId={accion.lead.id} cliente={(mapas.c.get(accion.lead.cliente_id) || {}).nombre || "el cliente"} titulo="Agendar la próxima acción" onCerrar={() => setAccion(null)} onAgendada={async () => { await recargar(); onCambio(); }} />}
      {accion && accion.tipo !== "agendar" && <RegistrarContactoModal api={api} lead={filaAccion(accion.lead)} tipoInicial={accion.tipo} onCerrar={() => setAccion(null)} onRegistrado={async () => { await recargar(); onCambio(); }} />}
    </>
  );
}

/* =========================================================
   AGENDA
========================================================= */
/** Un grupo de la Agenda (vencidas, hoy, próximas): cada tarea se marca hecha, se reprograma o se cancela aquí mismo. */
function GrupoTareas({ api, titulo, tareas, infoLeads, accion, onAbrir, onAviso }) {
  if (tareas.length === 0) return null;
  return (
    <Tarjeta titulo={`${titulo} (${tareas.length})`}>
      <ul className="flex flex-col divide-y divide-stone-100">
        {tareas.map((t) => {
          const info = infoLeads[t.lead_id];
          return (
            <TareaFila key={t.id} api={api} t={t} puedeEditar accion={accion} onAviso={onAviso}
              clienteConCorreo={!!(info && info.conCorreo)}
              subtitulo={info ? `${info.cliente} · ${etapaNombre(info.etapa)}` : ""}
              onAbrir={t.lead_id ? () => onAbrir(t.lead_id) : null} />
          );
        })}
      </ul>
    </Tarjeta>
  );
}

function Agenda({ api, catalogos, abrirLead, version, onCambio }) {
  const [todas, setTodas] = useState(false);
  const { cargando, error, datos, recargar } = useCarga(() => api("tareas.list", { todas }), [api, todas, version]);
  const [msg, setMsg] = useState("");
  const [aviso, setAviso] = useState(null);
  if (cargando && !datos) return <Cargando />;
  if (error && !datos) return <Aviso>{error}</Aviso>;
  const g = agruparTareas(datos.tareas);
  const accion = async (fn) => { setMsg(""); setAviso(null); try { await fn(); await recargar(); onCambio(); } catch (e) { setMsg(mensajeError(e)); } };
  return (
    <>
      {catalogos.veTodo && (
        <div className="flex border border-stone-300 self-start">
          <button onClick={() => setTodas(false)} className={`px-3 py-1.5 text-sm ${!todas ? "bg-stone-900 text-white" : "bg-white text-stone-700"}`}>Mis tareas</button>
          <button onClick={() => setTodas(true)} className={`px-3 py-1.5 text-sm ${todas ? "bg-stone-900 text-white" : "bg-white text-stone-700"}`}>Todo el local</button>
        </div>
      )}
      {msg && <Aviso>{msg}</Aviso>}
      {aviso && <Aviso tipo={aviso.ok ? "ok" : "info"}>{aviso.texto}</Aviso>}
      {datos.tareas.length === 0 && <Tarjeta><p className="text-sm text-stone-500">No hay tareas pendientes. Agenda llamadas y visitas desde la ficha de cada lead.</p></Tarjeta>}
      <GrupoTareas api={api} titulo="Vencidas" tareas={g.vencidas} infoLeads={datos.leads} accion={accion} onAbrir={abrirLead} onAviso={setAviso} />
      <GrupoTareas api={api} titulo="Hoy" tareas={g.hoy} infoLeads={datos.leads} accion={accion} onAbrir={abrirLead} onAviso={setAviso} />
      <GrupoTareas api={api} titulo="Próximas" tareas={g.proximas} infoLeads={datos.leads} accion={accion} onAbrir={abrirLead} onAviso={setAviso} />
    </>
  );
}

/* =========================================================
   INICIO (la estación apenas entra)
========================================================= */
function Inicio({ api, catalogos, abrirLead, irA, version, onCambio }) {
  const { cargando, error, datos } = useCarga(async () => {
    const [l, t, r, p, c, ge] = await Promise.all([
      api("leads.list", { todos: catalogos.puedeAsignar }),
      catalogos.puedeAgenda ? api("tareas.list", { todas: catalogos.puedeAsignar }) : Promise.resolve({ tareas: [], leads: {} }),
      api("reservas.list").catch(() => ({ reservas: [] })),
      catalogos.puedeAsignar ? api("cotizaciones.pendientes").catch(() => ({ pendientes: [] })) : Promise.resolve({ pendientes: [] }),
      catalogos.puedeComision ? api("comisiones.resumen").catch(() => null) : Promise.resolve(null),
      catalogos.puedeAsignar ? api("gestion.resumen").catch(() => null) : Promise.resolve(null),
    ]);
    return { l, t, r, p, c, ge };
  }, [api, version]);
  if (cargando && !datos) return <Cargando />;
  if (error && !datos) return <Aviso>{error}</Aviso>;
  const { l, t, r, p, c, ge } = datos;
  const porAtender = leadsPorAtender(l.leads);
  const g = agruparTareas(t.tareas);
  const cliente = (id) => (l.clientes.find((c) => c.id === id) || {}).nombre || "Cliente";
  const kpi = (titulo, valor, destacado, onClick) => (
    <button onClick={onClick} className={`text-left bg-white border p-4 hover:shadow-elevada hover:-translate-y-px ${destacado ? "border-amber-400 ring-1 ring-amber-200" : "border-stone-200"} hover:border-amber-500`}>
      <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{titulo}</p>
      <p className={`text-3xl font-bold tabular-nums mt-1 ${destacado ? "text-amber-600" : "text-stone-900"}`}>{valor}</p>
    </button>
  );
  const alcance = catalogos.puedeAsignar ? "del local" : "tuyos";
  return (
    <>
      <AvisosDelSupervisor api={api} version={version} abrirLead={abrirLead} />
      {catalogos.puedePedirTasacion && <MisTasaciones api={api} version={version} abrirLead={abrirLead} />}
      <FranjaAlertas resumen={ge} onVer={() => irA("gestion")} />
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-4">
        {catalogos.puedeAsignar && kpi("Descuentos por aprobar", p.pendientes.length, p.pendientes.length > 0, () => irA("aprobaciones"))}
        {kpi(`Leads por atender`, porAtender.length, porAtender.length > 0, () => irA("leads"))}
        {kpi("Tareas de hoy", g.hoy.length, g.hoy.length > 0, () => irA("agenda"))}
        {kpi("Tareas vencidas", g.vencidas.length, false, () => irA("agenda"))}
        {kpi("En seguimiento", l.leads.filter((x) => x.etapa === "seguimiento").length, false, () => irA("leads"))}
        {kpi("Reservas activas", r.reservas.length, false, () => irA("leads"))}
      </div>

      {r.reservas.length > 0 && (
        <Tarjeta titulo="Reservas activas" ayuda="Cuando una reserva vence, el vehículo vuelve solo a estar disponible.">
          <ul className="flex flex-col divide-y divide-stone-100">
            {r.reservas.map((x) => (
              <li key={x.id}><button {...alPasar(x.lead_id)} onClick={() => abrirLead(x.lead_id)} className="w-full text-left py-2 text-sm hover:bg-amber-50 px-1 flex flex-wrap gap-x-3">
                <span className="text-stone-900">{x.cliente}</span><span className="text-stone-600">{x.vehiculo}</span>
                <span className="font-mono text-stone-700">{clp(x.monto)}</span><span className={Date.parse(x.vence_en) - Date.now() < 86400000 ? "text-rose-700" : "text-stone-500"}>{textoVencimiento(x.vence_en)}</span>
              </button></li>
            ))}
          </ul>
        </Tarjeta>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Tarjeta titulo="Por atender ahora" ayuda={`Leads nuevos ${alcance} que aún no tienen ningún contacto.`}>
          {porAtender.length === 0 ? <p className="text-sm text-stone-500">No tienes leads nuevos pendientes. 👌</p> : (
            <ul className="flex flex-col divide-y divide-stone-100">
              {porAtender.slice(0, 6).map((x) => (
                <li key={x.id}><button {...alPasar(x.id)} onClick={() => abrirLead(x.id)} className="w-full text-left py-2 text-sm hover:bg-amber-50 px-1">
                  <span className="text-stone-900">{cliente(x.cliente_id)}</span><span className="text-xs text-stone-500"> · {x.fuente || "—"} · {hace(x.creado_en)}</span>
                </button></li>
              ))}
            </ul>
          )}
        </Tarjeta>
        <Tarjeta titulo="Para hacer hoy" ayuda="Tareas vencidas y de hoy.">
          {g.vencidas.length + g.hoy.length === 0 ? <p className="text-sm text-stone-500">Nada pendiente para hoy.</p> : (
            <ul className="flex flex-col divide-y divide-stone-100">
              {[...g.vencidas, ...g.hoy].slice(0, 6).map((x) => (
                <li key={x.id}><button onClick={() => x.lead_id && abrirLead(x.lead_id)} className="w-full text-left py-2 text-sm hover:bg-amber-50 px-1">
                  <span className={claseTarea(x.vence_en) === "vencida" ? "text-rose-700" : "text-stone-900"}>{x.titulo}</span>
                  <span className="text-xs text-stone-500"> · {t.leads[x.lead_id] ? t.leads[x.lead_id].cliente : ""} · {fechaHora(x.vence_en)}</span>
                </button></li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>

      {c && (catalogos.puedeAsignar ? (
        <Tarjeta titulo={`Ventas del equipo · ${c.nombreMes}`} ayuda="Solo cuentan las ventas aprobadas.">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
            <span>Ventas: <strong className="font-mono">{c.totales.unidades}</strong>{c.meta > 0 ? <span className="text-stone-500"> (meta {c.meta} por ejecutivo)</span> : null}</span>
            <span>Vendido: <strong className="font-mono">{clp(c.totales.montoVendido)}</strong></span>
            <span>Comisiones del equipo: <strong className="font-mono">{clp(c.totales.produccion)}</strong></span>
            <button onClick={() => irA("ventas")} className={BTN}>Ver detalle por ejecutivo</button>
          </div>
        </Tarjeta>
      ) : <TarjetaComision resumen={c} />)}
    </>
  );
}

/* =========================================================
   ENTRADA DEL MÓDULO
========================================================= */
export function ModuloVentas({ permisos = [], esAdmin = false, renderEstimador, renderFichas }) {
  const can = (p) => esAdmin || permisos.includes(p);
  const usaLeads = can("leads.propios") || can("leads.local") || can("leads.asignar");
  const [localSel, setLocalSel] = useState("");
  const [tab, setTab] = useGuardado(esAdmin ? "ventas-admin" : "ventas", usaLeads ? "hoy" : "inventario", ["hoy", "inicio", "leads", "whatsapp", "wa-ajustes", "agenda", "ventas", "gestion", "tasaciones", "aprobaciones", "compras", "prospeccion", "inspecciones", "fichas", "equipo", "validaciones", "anuncios", "marketing", "finanzas", "inventario", "clientes"]);
  const [version, setVersion] = useState(0);
  const [leadAbierto, setLeadAbierto] = useState(null);
  const [leadEditando, setLeadEditando] = useState(null);
  const subir = useCallback(() => setVersion((v) => v + 1), []);

  const api = useCallback((op, params) => window.auth.ventas(op, { ...(localSel ? { localId: localSel } : {}), ...params }), [localSel]);
  const cat = useCarga(() => api("catalogos"), [api]);
  // Con varios locales, la cuenta maestra debe elegir uno antes de ver o crear datos.
  const locales = (cat.datos && cat.datos.locales) || [];
  useEffect(() => { if (esAdmin && !localSel && locales.filter((l) => l.activo).length > 0) setLocalSel(locales.filter((l) => l.activo)[0].id); }, [esAdmin, localSel, locales]);

  // Cuántos descuentos esperan aprobación (solo para quien los aprueba): se muestra como insignia en la pestaña.
  const puedeAprobar = can("leads.asignar");
  const pend = useCarga(() => (puedeAprobar
    ? Promise.all([api("cotizaciones.pendientes").then((r) => r.pendientes.length).catch(() => 0), api("cierres.list", { estado: "pendiente" }).then((r) => r.cierres.length).catch(() => 0), api("reservas.por_validar", {}).then((r) => r.reservas.length).catch(() => 0)]).then(([a, b, c]) => a + b + c)
    : Promise.resolve(0)), [api, version, puedeAprobar]);
  // Mensajes de WhatsApp sin leer (insignia en la pestaña y aviso en «Hoy»): se revisa cada 30 segundos.
  // Módulos del plan de la empresa (los entrega «catalogos»); mientras no llegan, no se oculta nada.
  const modulos = cat.datos && cat.datos.modulos;
  const conModulo = (m) => !modulos || modulos.includes(m);
  const hayWa = !!cat.datos && conModulo("whatsapp");
  const waNoLeidos = useCarga(() => (usaLeads && hayWa ? api("wa.resumen", {}).then((r) => r.noLeidos || 0).catch(() => 0) : Promise.resolve(0)), [api, version, usaLeads, hayWa]);
  useCadaTanto(waNoLeidos.recargar, 30000, usaLeads && hayWa);

  if (cat.cargando && !cat.datos) return <Cargando />;
  if (cat.error && !cat.datos) return <Aviso>{cat.error}</Aviso>;

  const catalogos = {
    ...cat.datos, puedeAsignar: can("leads.asignar"), veTodo: can("leads.asignar") || can("leads.local"), puedeAgenda: can("agenda.usar") || can("leads.asignar"),
    puedeComision: can("comisiones.propias") || can("comisiones.local") || can("leads.asignar"),
    puedePedirTasacion: can("tasaciones.pedir") || can("leads.asignar"),
    puedeInspecciones: can("inspecciones.pedir") || can("leads.asignar"),
    tiposLead: [(can("ventas.operar") || can("leads.asignar")) && "venta", (can("compras.operar") || can("leads.asignar")) && "compra", (can("consignaciones.operar") || can("leads.asignar")) && "consignacion"].filter(Boolean),
  };
  const puedeCompras = can("compras.operar") || can("consignaciones.operar") || can("leads.asignar");
  const opciones = [];
  if (usaLeads) opciones.push(["hoy", "Hoy"], ["inicio", "Inicio"], ["leads", "Leads"], ["whatsapp", "WhatsApp", waNoLeidos.datos || 0]);
  if (catalogos.puedeAgenda) opciones.push(["agenda", "Agenda"]);
  if (catalogos.puedeComision) opciones.push(["ventas", "Ventas"]);
  if (puedeAprobar) opciones.push(["gestion", "Gestión"], ["tasaciones", "Tasaciones"], ["aprobaciones", "Aprobaciones", pend.datos || 0]);
  if (usaLeads && puedeCompras) opciones.push(["compras", "Compras y consignaciones"], ["prospeccion", "Generación de leads"]);
  if (catalogos.puedeInspecciones) opciones.push(["inspecciones", "Inspecciones"]);
  if (puedeAprobar && renderFichas) opciones.push(["fichas", "Fichas de inspectores"]);
  if (puedeAprobar) opciones.push(["equipo", "Equipo"]);
  if (puedeAprobar) opciones.push(["validaciones", "Validaciones"], ["anuncios", "Avisos"], ["marketing", "Marketing"]);
  if (puedeAprobar) opciones.push(["finanzas", "Finanzas"], ["wa-ajustes", "Ajustes de WhatsApp"]);
  opciones.push(["inventario", "Inventario"]);
  if (usaLeads) opciones.push(["clientes", "Clientes"]);

  // Lo que el plan no incluye no aparece.
  const fuera = { whatsapp: "whatsapp", "wa-ajustes": "whatsapp", marketing: "marketing" };
  for (let i = opciones.length - 1; i >= 0; i--) if (fuera[opciones[i][0]] && !conModulo(fuera[opciones[i][0]])) opciones.splice(i, 1);

  // Si la pestaña recordada ya no está disponible para esta persona, se usa la primera.
  const tabVigente = opciones.some((o) => o[0] === tab) ? tab : (opciones[0] || [])[0];
  const GRUPOS = [
    { titulo: "Trabajo diario", ids: ["hoy", "inicio", "leads", "whatsapp", "agenda", "clientes", "inventario"] },
    { titulo: "Comercial", ids: ["ventas", "gestion", "aprobaciones", "compras", "prospeccion", "tasaciones", "inspecciones", "fichas", "equipo"] },
    { titulo: "Operación", ids: ["validaciones", "anuncios", "marketing"] },
    { titulo: "Administración", ids: ["finanzas", "wa-ajustes"] },
  ];

  return (
    <div className="lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-6 lg:items-start">
      <aside className="hidden lg:block lg:sticky lg:top-4"><NavegacionLateral valor={tabVigente} onCambio={setTab} opciones={opciones} grupos={GRUPOS} /></aside>
    <div className="flex flex-col gap-5 min-w-0">
      {esAdmin && locales.length > 1 && (
        <div className="flex items-center gap-3 text-sm text-stone-700">Local:
          <select value={localSel} onChange={(e) => setLocalSel(e.target.value)} className={`${INPUT} md:w-64`}>{locales.filter((l) => l.activo).map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}</select>
        </div>
      )}
      <div className="lg:hidden"><Pestanas valor={tabVigente} onCambio={setTab} opciones={opciones} /></div>
      <ErrorBoundary clave={tabVigente}>
      {tabVigente === "hoy" && (waNoLeidos.datos || 0) > 0 && (
        <button type="button" onClick={() => setTab("whatsapp")} className="text-left bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 text-sm rounded-xl hover:bg-emerald-100">
          💬 Tienes <b>{waNoLeidos.datos}</b> mensaje{waNoLeidos.datos === 1 ? "" : "s"} de WhatsApp sin leer. <span className="underline">Ir a la bandeja</span>
        </button>
      )}
      {tabVigente === "whatsapp" && <BandejaWhatsapp api={api} abrirLead={setLeadAbierto} locales={locales} onCambio={waNoLeidos.recargar} />}
      {tabVigente === "wa-ajustes" && <AjustesWhatsapp api={api} locales={locales} />}
      {tabVigente === "hoy" && <Hoy api={api} catalogos={catalogos} abrirLead={setLeadAbierto} version={version} onCambio={subir} />}
      {tabVigente === "inicio" && <Inicio api={api} catalogos={catalogos} abrirLead={setLeadAbierto} irA={setTab} version={version} onCambio={subir} />}
      {tabVigente === "leads" && <Leads api={api} catalogos={catalogos} abrirLead={setLeadAbierto} version={version} onCambio={subir} />}
      {tabVigente === "tasaciones" && <ModuloTasaciones api={api} permisos={permisos} esAdmin={esAdmin} renderEstimador={renderEstimador} />}
      {tabVigente === "prospeccion" && <ModuloProspeccion api={api} abrirLead={setLeadAbierto} version={version} onCambio={subir} />}
      {tabVigente === "compras" && <ModuloCompras api={api} permisos={permisos} esAdmin={esAdmin} abrirLead={setLeadAbierto} version={version} onCambio={subir} />}
      {tabVigente === "marketing" && <ModuloMarketing api={api} permisos={permisos} esAdmin={esAdmin} />}
      {tabVigente === "anuncios" && <ModuloAnuncios api={api} permisos={permisos} esAdmin={esAdmin} />}
      {tabVigente === "validaciones" && <ModuloValidaciones api={api} permisos={permisos} esAdmin={esAdmin} />}
      {tabVigente === "inspecciones" && <ModuloInspecciones api={api} permisos={permisos} esAdmin={esAdmin} />}
      {tabVigente === "fichas" && renderFichas && renderFichas()}
      {tabVigente === "equipo" && <HabilitacionesEquipo api={api} />}
      {tabVigente === "gestion" && <Gestion api={api} abrirLead={setLeadAbierto} version={version} onCambio={subir} />}
      {tabVigente === "ventas" && <Ventas api={api} catalogos={catalogos} abrirLead={setLeadAbierto} version={version} onCambio={subir} />}
      {tabVigente === "aprobaciones" && <AprobacionesTodo api={api} version={version} abrirLead={setLeadAbierto} onCambio={subir} />}
      {tabVigente === "agenda" && <Agenda api={api} catalogos={catalogos} abrirLead={setLeadAbierto} version={version} onCambio={subir} />}
      {tabVigente === "inventario" && <Inventario api={api} onCambio={subir} />}
      {tabVigente === "clientes" && <Clientes api={api} />}
      {tabVigente === "finanzas" && <ModuloFinanzas api={api} />}
      </ErrorBoundary>

      {leadAbierto && !leadEditando && (
        <LeadFicha api={api} leadId={leadAbierto} catalogos={catalogos} onCerrar={() => setLeadAbierto(null)} onCambio={subir}
          onEditar={async () => { const r = await api("leads.get", { id: leadAbierto }); setLeadEditando({ ...r.lead, cliente: r.cliente }); }} />
      )}
      {leadEditando && <FormLead api={api} catalogos={catalogos} lead={leadEditando} onCerrar={() => setLeadEditando(null)} onGuardado={() => { setLeadEditando(null); subir(); }} />}
    </div>
    </div>
  );
}
