// Plan y cobro (Configuración de una automotora que no es la primera): contratar Pro o Enterprise con tarjeta (Flow), ver cobros y cancelar.
import React, { useCallback, useEffect, useState } from "react";

const NOMBRES = { gratuito: "Gratuito", pro: "Pro", enterprise: "Enterprise" };
const INCLUYE = {
  pro: "Hasta 3 locales, 15 usuarios y 200 vehículos · WhatsApp y Marketing",
  enterprise: "Locales, usuarios y vehículos sin límite · WhatsApp, Marketing, asistente con IA, Meta y Google Ads, portales",
};
const ESTADOS = {
  pendiente: "Esperando el primer pago",
  activa: "Activa",
  impaga: "Cobro rechazado: reintentando",
  cancelando: "Cancelada: sigue hasta el fin del período pagado",
  cancelada: "Cancelada",
};
const BTN = "px-3 py-1.5 text-sm border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-50";
const BTN_P = "px-3 py-1.5 text-sm bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50";
const clp = (n) => `$${Number(n).toLocaleString("es-CL")}`;
const fecha = (t) => (t ? new Date(t).toLocaleDateString("es-CL", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const ERRORES = {
  cobro_no_disponible: "El cobro con tarjeta todavía no está disponible. Intenta más tarde.",
  ya_contratado: "Ya tienes ese plan contratado.",
  correo_invalido: "El correo del administrador no es válido.",
  sin_suscripcion_activa: "No hay una suscripción activa para cancelar.",
};

export function PlanYCobro() {
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(async () => { try { setD(await window.auth.crm("facturacion.estado", {})); } catch { setMsg("No se pudo leer el estado del plan."); } }, []);
  useEffect(() => {
    cargar();
    // Vuelta desde la página de inscripción de la tarjeta.
    try {
      const q = new URLSearchParams(window.location.search).get("facturacion");
      if (q) { setMsg(q === "ok" ? "Tarjeta inscrita. Si el primer cobro se aprobó, tu plan ya está activo." : "No se pudo inscribir la tarjeta. Inténtalo de nuevo."); window.history.replaceState({}, "", window.location.pathname); }
    } catch { /* sin historial */ }
  }, [cargar]);

  const correr = async (op, params, despues) => {
    setOcupado(true); setMsg("");
    try { const r = await window.auth.crm(op, params); await despues(r); }
    catch (e) { setMsg(ERRORES[e && e.message] || "No se pudo completar. Inténtalo de nuevo."); }
    setOcupado(false);
  };
  const contratar = (plan) => correr("facturacion.iniciar", { plan }, async (r) => {
    if (r.url) { window.location.href = r.url; return; } // Flow: inscribir la tarjeta una sola vez
    setMsg("Plan contratado."); await cargar();
  });
  const cancelar = () => window.confirm("¿Cancelar la suscripción? Mantienes el plan hasta el fin del período ya pagado y luego pasas a Gratuito.") && correr("facturacion.cancelar", {}, async () => { setMsg("Suscripción cancelada."); await cargar(); });

  if (!d) return <div className="bg-white border border-stone-200 p-5 text-sm text-stone-500">{msg || "Cargando plan…"}</div>;
  const s = d.suscripcion;
  const vigente = s && ["activa", "impaga", "cancelando"].includes(s.estado);
  return (
    <div className="bg-white border border-stone-200 p-5 flex flex-col gap-3">
      <div>
        <h3 className="font-serif text-lg text-stone-900">Plan y cobro</h3>
        <p className="text-sm text-stone-600">Tu plan actual: <strong>{NOMBRES[d.planActual] || d.planActual}</strong>{s ? ` · ${ESTADOS[s.estado] || s.estado}` : ""}</p>
        {s && s.hasta && <p className="text-xs text-stone-500">Pagado hasta el {fecha(s.hasta)}{s.proximoCobro && s.estado === "activa" ? ` · próximo cobro ${fecha(s.proximoCobro)}` : ""}</p>}
        {s && s.error && <p className="text-xs text-rose-600">{s.error}</p>}
      </div>

      {!d.disponible && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2">El cobro con tarjeta aún no está habilitado. Escríbenos para contratar un plan.</p>}

      <div className="grid sm:grid-cols-2 gap-3">
        {["pro", "enterprise"].map((p) => {
          const pr = d.precios[p]; const actual = d.planActual === p && vigente;
          return (
            <div key={p} className={`border p-3 flex flex-col gap-2 ${actual ? "border-emerald-400 bg-emerald-50" : "border-stone-200"}`}>
              <p className="font-medium text-stone-900">{NOMBRES[p]}</p>
              <p className="text-sm"><span className="text-xl font-serif text-stone-900">{clp(pr.neto)}</span> + IVA / mes <span className="text-xs text-stone-500">({clp(pr.total)} con IVA)</span></p>
              <p className="text-xs text-stone-600">{INCLUYE[p]}</p>
              {actual ? <p className="text-xs text-emerald-700">Tu plan actual</p>
                : <button type="button" className={BTN_P} disabled={ocupado || !d.disponible} onClick={() => contratar(p)}>{vigente ? `Cambiar a ${NOMBRES[p]}` : `Contratar ${NOMBRES[p]}`}</button>}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-stone-500">Pagas con tarjeta, se cobra sola cada mes y puedes cancelar cuando quieras. La tarjeta se inscribe en Flow (no la vemos ni la guardamos).</p>

      {vigente && s.estado !== "cancelando" && <div><button type="button" className={BTN} disabled={ocupado} onClick={cancelar}>Cancelar suscripción</button></div>}

      {d.cobros.length > 0 && (
        <table className="text-xs w-full">
          <thead><tr className="text-left text-stone-500"><th className="py-1">Período</th><th>Monto</th><th>Estado</th></tr></thead>
          <tbody>{d.cobros.map((c, i) => (
            <tr key={i} className="border-t border-stone-100"><td className="py-1">{fecha(c.periodo_desde)} – {fecha(c.periodo_hasta)}</td><td>{clp(c.monto_clp)}</td><td className={c.estado === "pagado" ? "text-emerald-700" : "text-rose-600"}>{c.estado}{c.error ? ` · ${c.error}` : ""}</td></tr>
          ))}</tbody>
        </table>
      )}
      {(msg || d.aviso) && <p className="text-xs text-stone-600">{msg || d.aviso}</p>}
    </div>
  );
}
