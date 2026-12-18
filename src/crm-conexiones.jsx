// WhatsApp propio de la automotora (Configuración): el Administrador pega los datos de su app de Meta. Lo guardado no se vuelve a mostrar.
import React, { useCallback, useEffect, useState } from "react";

const ERRORES = {
  token_invalido: "El token de acceso no tiene el formato esperado.",
  numero_invalido: "El identificador del número son solo dígitos (no es el teléfono).",
  cuenta_invalida: "El identificador de la cuenta de WhatsApp Business son solo dígitos.",
  secreto_invalido: "El secreto de la app son letras y números de la configuración básica en Meta.",
  clave_correo_invalida: "La clave de Resend debe empezar con «re_».",
  remitente_invalido: "Escribe el remitente como «Nombre <avisos@tudominio.cl>» o solo la dirección.",
  dominio_de_la_plataforma: "El remitente debe ser de TU dominio, ya verificado en tu cuenta de Resend. No se puede usar el de Pista.",
  cuenta_ads_invalida: "El identificador de la cuenta publicitaria son solo dígitos (puede llevar «act_» delante).",
  clave_ia_invalida: "La clave de Anthropic debe empezar con «sk-ant-».",
  plan_sin_modulo: "Tu plan no incluye este módulo.",
};
const INPUT = "mt-1 w-full border border-stone-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500";
const BTN = "px-3 py-1.5 text-sm border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50";
const VACIO = { token: "", phoneNumberId: "", wabaId: "", appSecret: "" };

/** Meta Ads: cuenta publicitaria y token propios (solo lectura) para ver el gasto y recibir los formularios de anuncios. */
export function AdsPropio() {
  const [estado, setEstado] = useState(null);
  const [f, setF] = useState({ cuenta: "", token: "", tokenLeads: "" });
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const correr = useCallback(async (op, params, exito) => {
    setOcupado(true); setMsg("");
    try { setEstado(await window.auth.crm(op, params)); if (exito) { setF({ cuenta: "", token: "", tokenLeads: "" }); setMsg(exito); } }
    catch (e) { setMsg(ERRORES[e && e.message] || (e && e.detalle) || "No se pudo completar. Inténtalo de nuevo."); }
    setOcupado(false);
  }, []);
  useEffect(() => { correr("conexiones.get", {}); }, [correr]);
  if (estado && !estado.adsDisponible) return null;
  const a = estado && estado.ads;
  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Tus anuncios (Meta)</h3>
        <p className="text-xs text-stone-500">Con la cuenta publicitaria de tu automotora Pista lee el gasto de tus campañas (solo lectura) y recibe los formularios de anuncios como leads. Las claves se guardan cifradas.</p>
      </div>
      {!a ? <p className="text-sm text-stone-500">{msg || "Cargando…"}</p> : (
        <>
          <p className={`text-sm ${a.conectada ? "text-emerald-700" : "text-stone-600"}`}>{a.conectada ? `✓ Cuenta ${a.cuenta} conectada` : "Sin conectar"}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm text-stone-700">Identificador de la cuenta publicitaria
              <input type="text" autoComplete="off" value={f.cuenta} onChange={(e) => setF({ ...f, cuenta: e.target.value })} placeholder={a.cuenta || "act_123456789"} className={INPUT} />
            </label>
            <label className="text-sm text-stone-700">Token de acceso (ads_read)
              <input type="password" autoComplete="off" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} placeholder={a.tieneToken ? "guardado (escribe para cambiarlo)" : ""} className={INPUT} />
            </label>
            <label className="text-sm text-stone-700 md:col-span-2">Token para formularios de anuncios (opcional; si no, se usa el de arriba)
              <input type="password" autoComplete="off" value={f.tokenLeads} onChange={(e) => setF({ ...f, tokenLeads: e.target.value })} placeholder={a.tieneTokenLeads ? "guardado (escribe para cambiarlo)" : ""} className={INPUT} />
            </label>
          </div>
          {a.claveGoogle && <p className="text-xs text-stone-600">Clave para los formularios de Google Ads: <span className="font-mono break-all select-all">{a.claveGoogle}</span> (la dirección a usar está en Marketing → Leads).</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={BTN} disabled={ocupado || (!f.cuenta.trim() && !f.token.trim() && !f.tokenLeads.trim())} onClick={() => correr("conexiones.guardar_ads", { datos: f }, "Guardado.")}>Guardar</button>
            {a.conectada && <button type="button" className={BTN} disabled={ocupado} onClick={() => window.confirm("¿Desconectar Meta Ads? Se borran las claves guardadas.") && correr("conexiones.quitar_ads", {}, "Desconectado.")}>Desconectar</button>}
            {msg && <span className="text-xs text-stone-600">{msg}</span>}
          </div>
        </>
      )}
    </div>
  );
}

/** Asistente con IA: la clave de Anthropic es de la automotora y el uso se cobra a su cuenta. */
export function IaPropia() {
  const [estado, setEstado] = useState(null);
  const [clave, setClave] = useState("");
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const correr = useCallback(async (op, params, exito) => {
    setOcupado(true); setMsg("");
    try { setEstado(await window.auth.crm(op, params)); if (exito) { setClave(""); setMsg(exito); } }
    catch (e) { setMsg(ERRORES[e && e.message] || (e && e.detalle) || "No se pudo completar. Inténtalo de nuevo."); }
    setOcupado(false);
  }, []);
  useEffect(() => { correr("conexiones.get", {}); }, [correr]);
  if (estado && !estado.iaDisponible) return null;
  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Tu asistente con IA</h3>
        <p className="text-xs text-stone-500">Responde por WhatsApp fuera de horario con Claude. Usa TU cuenta de Anthropic (console.anthropic.com → API Keys): el consumo se cobra ahí. La clave se guarda cifrada y no se vuelve a mostrar.</p>
      </div>
      {!estado ? <p className="text-sm text-stone-500">{msg || "Cargando…"}</p> : (
        <>
          <p className={`text-sm ${estado.ia.conectada ? "text-emerald-700" : "text-stone-600"}`}>{estado.ia.conectada ? "✓ Clave guardada" : "Sin conectar"}</p>
          <label className="text-sm text-stone-700">Clave de Anthropic
            <input type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} placeholder={estado.ia.conectada ? "guardada (escribe para cambiarla)" : "sk-ant-…"} className={INPUT} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={BTN} disabled={ocupado || !clave.trim()} onClick={() => correr("conexiones.guardar_ia", { datos: { apiKey: clave } }, "Guardada.")}>Guardar</button>
            {estado.ia.conectada && <button type="button" className={BTN} disabled={ocupado} onClick={() => window.confirm("¿Quitar la clave? El asistente con IA dejará de responder.") && correr("conexiones.quitar_ia", {}, "Quitada.")}>Quitar</button>}
            {msg && <span className="text-xs text-stone-600">{msg}</span>}
          </div>
        </>
      )}
    </div>
  );
}

/** Correo propio: la automotora conecta su cuenta de Resend y envía desde su dominio. Sin esto, no sale ningún aviso por correo. */
export function CorreoPropio() {
  const [estado, setEstado] = useState(null);
  const [f, setF] = useState({ apiKey: "", desde: "" });
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const correr = useCallback(async (op, params, exito) => {
    setOcupado(true); setMsg("");
    try { setEstado(await window.auth.crm(op, params)); if (exito) { setF({ apiKey: "", desde: "" }); setMsg(exito); } }
    catch (e) { setMsg(ERRORES[e && e.message] || (e && e.detalle) || "No se pudo completar. Inténtalo de nuevo."); }
    setOcupado(false);
  }, []);
  useEffect(() => { correr("conexiones.get", {}); }, [correr]);
  const c = estado && estado.correo;
  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Tu correo</h3>
        <p className="text-xs text-stone-500">Los avisos y las invitaciones salen desde TU dominio, con tu cuenta de Resend. Mientras no la conectes, no se envía ningún correo.</p>
      </div>
      {!c ? <p className="text-sm text-stone-500">{msg || "Cargando…"}</p> : (
        <>
          <p className={`text-sm ${c.conectado ? "text-emerald-700" : "text-stone-600"}`}>{c.conectado ? `✓ Enviando como ${c.desde}` : "Sin conectar"}</p>
          <ol className="text-xs text-stone-600 list-decimal pl-5 flex flex-col gap-0.5">
            <li>Crea una cuenta en resend.com y agrega tu dominio (Domains → Add Domain).</li>
            <li>Publica en el DNS de tu dominio los registros que Resend te muestra y espera a que diga «Verified».</li>
            <li>Crea una clave (API Keys) y pégala aquí con el remitente, por ejemplo «Mi Automotora &lt;avisos@midominio.cl&gt;».</li>
          </ol>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm text-stone-700">Clave de Resend
              <input type="password" autoComplete="off" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} placeholder={c.tieneClave ? "guardada (escribe para cambiarla)" : "re_…"} className={INPUT} />
            </label>
            <label className="text-sm text-stone-700">Remitente
              <input type="text" autoComplete="off" value={f.desde} onChange={(e) => setF({ ...f, desde: e.target.value })} placeholder={c.desde || "Mi Automotora <avisos@midominio.cl>"} className={INPUT} />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={BTN} disabled={ocupado || (!f.apiKey.trim() && !f.desde.trim())} onClick={() => correr("conexiones.guardar_correo", { datos: f }, "Guardado.")}>Guardar</button>
            {c.conectado && <button type="button" className={BTN} disabled={ocupado} onClick={() => window.confirm("¿Desconectar el correo? Dejarán de salir avisos.") && correr("conexiones.quitar_correo", {}, "Desconectado.")}>Desconectar</button>}
            {msg && <span className="text-xs text-stone-600">{msg}</span>}
          </div>
        </>
      )}
    </div>
  );
}

export function WhatsappPropio() {
  const [estado, setEstado] = useState(null);
  const [f, setF] = useState(VACIO);
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const correr = useCallback(async (op, params, exito) => {
    setOcupado(true); setMsg("");
    try { setEstado(await window.auth.crm(op, params)); if (exito) { setF(VACIO); setMsg(exito); } }
    catch (e) { setMsg(ERRORES[e && e.message] || (e && e.detalle) || "No se pudo completar. Inténtalo de nuevo."); }
    setOcupado(false);
  }, []);
  useEffect(() => { correr("conexiones.get", {}); }, [correr]);
  const campo = (k, etiqueta, secreto, guardado) => (
    <label className="text-sm text-stone-700">{etiqueta}
      <input type={secreto ? "password" : "text"} autoComplete="off" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={guardado || ""} className={INPUT} />
    </label>
  );
  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Tu WhatsApp</h3>
        <p className="text-xs text-stone-500">Se conecta con la app de Meta de tu automotora (WhatsApp Cloud API). Las claves se guardan cifradas y no se vuelven a mostrar.</p>
      </div>
      {estado && estado.whatsappDisponible === false ? <p className="text-sm text-stone-600">Tu plan no incluye WhatsApp.</p> : !estado ? <p className="text-sm text-stone-500">{msg || "Cargando…"}</p> : (
        <>
          <p className={`text-sm ${estado.conectado ? "text-emerald-700" : "text-stone-600"}`}>{estado.conectado ? "✓ Credenciales guardadas" : "Sin conectar"}</p>
          <div className="text-sm text-stone-700 bg-stone-50 border border-stone-200 p-3 flex flex-col gap-1">
            <p>En Meta → WhatsApp → Configuración, pon esta URL de devolución y este token de verificación, y suscríbete a «messages».</p>
            <p>URL: <span className="font-mono text-xs break-all select-all">{estado.webhook}</span></p>
            <p>Token de verificación: <span className="font-mono text-xs break-all select-all">{estado.verifyToken}</span></p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {campo("token", "Token de acceso permanente", true, estado.tieneToken ? "guardado (escribe para cambiarlo)" : "")}
            {campo("appSecret", "Secreto de la app", true, estado.tieneSecreto ? "guardado (escribe para cambiarlo)" : "")}
            {campo("phoneNumberId", "Identificador del número", false, estado.phoneNumberId)}
            {campo("wabaId", "Identificador de la cuenta de WhatsApp Business", false, estado.wabaId)}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={BTN} disabled={ocupado || Object.values(f).every((x) => !x.trim())} onClick={() => correr("conexiones.guardar", { datos: f }, "Guardado.")}>Guardar</button>
            {estado.tieneToken && <button type="button" className={BTN} disabled={ocupado} onClick={() => window.confirm("¿Desconectar WhatsApp? Se borran las claves guardadas.") && correr("conexiones.quitar", {}, "Desconectado.")}>Desconectar</button>}
            {msg && <span className="text-xs text-stone-600">{msg}</span>}
          </div>
        </>
      )}
    </div>
  );
}
