// Superadministrador: las automotoras que usan Pista. Solo lo ve la cuenta maestra (el servidor lo comprueba en cada operación).
import React, { useCallback, useEffect, useState } from "react";

const crm = (op, params) => window.auth.crm(op, params);

const PLANES = [["gratuito", "Gratuito"], ["pro", "Pro"], ["enterprise", "Enterprise"]];
const ESTADOS = [["prueba", "En prueba"], ["activa", "Activa"], ["suspendida", "Suspendida"]];
const ERRORES = {
  codigo_invalido: "El código debe tener 2 a 40 caracteres: minúsculas, números, guion o guion bajo.",
  codigo_en_uso: "Ese código ya está en uso.",
  nombre_invalido: "Revisa el nombre (al menos 2 caracteres).",
  correo_invalido: "El correo del administrador no es válido.",
  plan_invalido: "Elige un plan.",
  falta_paso_b: "Falta ejecutar en la base el SQL «supabase-crm-empresas-unicos-b.sql» antes de crear otra empresa.",
  empresa_base: "A la primera empresa no se le puede cambiar el plan, el estado ni la clave desde aquí.",
};
const contar = (n, uno, varios) => `${n ?? "–"} ${n === 1 ? uno : varios}`;
const mensaje = (e) => ERRORES[e && e.message] || "No se pudo completar la operación. Inténtalo de nuevo.";

const INPUT = "border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500";
const BTN = "px-3 py-1.5 text-sm border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50";
const BTN_PRIMARIO = "px-4 py-2 text-sm bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50";
const VACIO = { nombre: "", codigo: "", plan: "pro", adminEmail: "", local: "" };

/** Quién está conectado: `super` administra empresas; `plataforma` es de la primera empresa (ve el estado del sistema). */
export function usePerfilAdmin() {
  const [perfil, setPerfil] = useState({ super: false, plataforma: true });
  useEffect(() => { let vivo = true; crm("empresas.get").then((r) => vivo && setPerfil({ super: !!r.super, plataforma: r.plataforma !== false })).catch(() => {}); return () => { vivo = false; }; }, []);
  return perfil;
}

function Credenciales({ datos, onCerrar }) {
  return (
    <div className="border border-amber-300 bg-amber-50 p-4 text-sm text-stone-800 flex flex-col gap-2">
      <p className="font-medium">Anota estos datos ahora: no se vuelven a mostrar.</p>
      <p>Código de automotora para ingresar: <span className="font-mono select-all">{datos.codigo_ingreso}</span></p>
      <p>Correo del administrador: <span className="font-mono">{datos.email}</span></p>
      <p>Clave: <span className="font-mono select-all">{datos.clave}</span></p>
      <p>Código de recuperación: <span className="font-mono select-all">{datos.recuperacion}</span></p>
      <button type="button" className={`${BTN} self-start`} onClick={onCerrar}>Ya los guardé</button>
    </div>
  );
}

export function EmpresasTab() {
  const [empresas, setEmpresas] = useState(null);
  const [error, setError] = useState("");
  const [nueva, setNueva] = useState(VACIO);
  const [entrega, setEntrega] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try { setEmpresas((await crm("empresas.list")).empresas); setError(""); } catch (e) { setError(mensaje(e)); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const hacer = async (fn) => {
    setOcupado(true); setError("");
    try { await fn(); await cargar(); } catch (e) { setError(mensaje(e)); }
    setOcupado(false);
  };

  const crear = (ev) => {
    ev.preventDefault();
    hacer(async () => {
      const r = await crm("empresas.create", { datos: nueva });
      setEntrega({ codigo_ingreso: r.codigo_ingreso, ...r.admin });
      setNueva(VACIO);
    });
  };
  const cambiar = (e, cambios) => {
    if (cambios.estado === "suspendida" && !window.confirm(`¿Suspender ${e.nombre}? Sus usuarios pierden el acceso de inmediato.`)) return;
    hacer(() => crm("empresas.update", { id: e.id, cambios }));
  };
  const nuevaClave = (e) => {
    const email = window.prompt(`Correo del administrador de ${e.nombre}. Se genera una clave nueva y la anterior deja de servir.`);
    if (!email) return;
    hacer(async () => { const r = await crm("empresas.nueva_clave", { id: e.id, email }); setEntrega({ codigo_ingreso: e.codigo_ingreso, ...r.admin }); });
  };
  const nuevoCodigo = (e) => {
    if (!window.confirm(`¿Generar un código de ingreso nuevo para ${e.nombre}? El actual deja de servir y su equipo tendrá que usar el nuevo. Las sesiones abiertas no se cierran.`)) return;
    hacer(() => crm("empresas.nuevo_codigo", { id: e.id }));
  };
  const quitar2fa = (e) => {
    if (!window.confirm(`¿Quitar el segundo factor del administrador de ${e.nombre}? Hazlo solo si perdió su teléfono y sus códigos de respaldo, y tras confirmar que es esa persona. Podrá volver a activarlo.`)) return;
    hacer(() => crm("empresas.reset_2fa", { id: e.id }));
  };
  const campo = (k) => ({ value: nueva[k], onChange: (ev) => setNueva({ ...nueva, [k]: ev.target.value }), className: INPUT });

  return (
    <div className="flex flex-col gap-4">
      {error && <div className="border border-rose-200 bg-rose-50 text-rose-800 px-4 py-3 text-sm">{error}</div>}
      {entrega && <Credenciales datos={entrega} onCerrar={() => setEntrega(null)} />}

      <div className="bg-white border border-stone-200 p-5">
        <h3 className="font-serif text-lg text-stone-900 mb-3">Automotoras</h3>
        {!empresas ? <p className="text-sm text-stone-500">Cargando…</p> : (
          <ul className="flex flex-col divide-y divide-stone-100">
            {empresas.map((e) => (
              <li key={e.id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
                <div className="min-w-[12rem] flex-1">
                  <p className="text-stone-900 font-medium">{e.nombre} <span className="font-mono text-xs text-stone-400">{e.codigo}</span></p>
                  <p className="text-xs text-stone-500">Código para ingresar: <span className="font-mono text-stone-800 select-all">{e.codigo_ingreso || "—"}</span></p>
                  <p className="text-xs text-stone-500">{contar(e.uso.locales, "local", "locales")} · {contar(e.uso.usuarios, "usuario", "usuarios")} · {contar(e.uso.vehiculos, "vehículo", "vehículos")}</p>
                </div>
                <select aria-label={`Plan de ${e.nombre}`} className={INPUT} value={e.plan} disabled={e.base || ocupado} onChange={(ev) => cambiar(e, { plan: ev.target.value })}>
                  {PLANES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
                <select aria-label={`Estado de ${e.nombre}`} className={INPUT} value={e.estado} disabled={e.base || ocupado} onChange={(ev) => cambiar(e, { estado: ev.target.value })}>
                  {ESTADOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
                {!e.base && <button type="button" className={BTN} disabled={ocupado} onClick={() => nuevaClave(e)}>Nueva clave</button>}
                {!e.base && <button type="button" className={BTN} disabled={ocupado} onClick={() => quitar2fa(e)}>Quitar 2FA</button>}
                <button type="button" className={BTN} disabled={ocupado} onClick={() => nuevoCodigo(e)}>Nuevo código de ingreso</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={crear} className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
        <h3 className="font-serif text-lg text-stone-900">Dar de alta una automotora</h3>
        <p className="text-xs text-stone-500">Se crea con su primer local y su administrador. WhatsApp, Ads y los avisos por correo aún no están disponibles para empresas nuevas.</p>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm text-stone-700 flex flex-col gap-1">Nombre<input required {...campo("nombre")} /></label>
          <label className="text-sm text-stone-700 flex flex-col gap-1">Código de ingreso<input required placeholder="autosur" autoCapitalize="none" {...campo("codigo")} /></label>
          <label className="text-sm text-stone-700 flex flex-col gap-1">Plan<select {...campo("plan")}>{PLANES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
          <label className="text-sm text-stone-700 flex flex-col gap-1">Correo del administrador<input required type="email" {...campo("adminEmail")} /></label>
          <label className="text-sm text-stone-700 flex flex-col gap-1">Primer local<input placeholder="Casa matriz" {...campo("local")} /></label>
        </div>
        <button type="submit" disabled={ocupado} className={`${BTN_PRIMARIO} self-start`}>{ocupado ? "Creando…" : "Crear automotora"}</button>
      </form>
    </div>
  );
}
