// Cobro de los planes de pago (Flow). Lógica pura: se prueba sin red.
// Precios y reglas de vigencia salen de aquí; planes-core.js sigue siendo la única fuente de límites y módulos.

export const IVA_PCT = 19;
/** Precio mensual NETO (sin IVA) en pesos. Se cobra con IVA incluido. */
export const PRECIOS_NETO = { pro: 129000, enterprise: 390000 };
export const PLANES_DE_PAGO = Object.keys(PRECIOS_NETO);
/** Días que se mantiene el plan tras un cobro rechazado (Flow reintenta en ese tiempo). */
export const DIAS_GRACIA = 5;

export const montoConIva = (plan) => Math.round(PRECIOS_NETO[plan] * (100 + IVA_PCT) / 100);
export const preciosVisibles = () => Object.fromEntries(PLANES_DE_PAGO.map((p) => [p, { neto: PRECIOS_NETO[p], total: montoConIva(p), ivaPct: IVA_PCT }]));

/** Identificador del plan en Flow: uno por automotora y plan (así el aviso de cobro llega con la empresa y se pueden dar precios propios). */
export const planFlowId = (empresaId, plan) => `pista-${String(empresaId).replace(/-/g, "").slice(0, 12)}-${plan}`;

/** Firma de Flow: HMAC-SHA256 (hex) de los parámetros ordenados por nombre y concatenados como nombre+valor, sin separadores. */
export async function firmarFlow(params, secretKey) {
  const texto = Object.keys(params).filter((k) => k !== "s").sort().map((k) => k + String(params[k])).join("");
  const llave = await crypto.subtle.importKey("raw", new TextEncoder().encode(secretKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", llave, new TextEncoder().encode(texto)));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** «2026-12-18 17:29:06» (hora de Chile, sin zona) → Date. null si no es una fecha. */
export function fechaFlow(t) {
  if (!t) return null;
  const d = new Date(String(t).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(t)) ? "" : "-03:00"));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Estados de factura de Flow: 0 impago, 1 pagado, 2 anulado. */
export const estadoFactura = (s) => (Number(s) === 1 ? "pagado" : Number(s) === 2 ? "anulado" : "impago");

/**
 * Estado de la suscripción a partir de lo que dice Flow. `sub`: respuesta de subscription/get (con `invoices`).
 * Estado de la suscripción en Flow (según la documentación general): 1 activa, 2 en prueba, 4 cancelada.
 * Devuelve { estado, hasta, proximoCobro, error }. `hasta` = fin del último período PAGADO.
 */
export function evaluarSuscripcion(sub) {
  if (!sub) return { estado: "pendiente", hasta: null, proximoCobro: null, error: null };
  const facturas = (Array.isArray(sub.invoices) ? sub.invoices : []).slice().sort((a, b) => Number(b.id) - Number(a.id));
  const pagadas = facturas.filter((f) => estadoFactura(f.status) === "pagado");
  const hasta = pagadas.map((f) => fechaFlow(f.period_end)).filter(Boolean).sort((a, b) => b - a)[0] || null;
  const ultima = facturas[0] || null;
  const error = ultima && estadoFactura(ultima.status) === "impago" && Number(ultima.error) === 1 ? String(ultima.errorDescription || "Cobro rechazado").slice(0, 200) : null;
  const proximoCobro = fechaFlow(sub.next_invoice_date);
  const base = { hasta, proximoCobro, error };
  if (Number(sub.status) === 4) return { ...base, estado: "cancelada" };
  if (!hasta) return { ...base, estado: "pendiente" }; // nunca se ha pagado nada: el plan NO se activa
  if (Number(sub.cancel_at_period_end) === 1) return { ...base, estado: "cancelando" };
  if (ultima && estadoFactura(ultima.status) === "impago") return { ...base, estado: "impaga" };
  return { ...base, estado: "activa" };
}

/**
 * Plan que debe regir hoy para una suscripción guardada. null = no tocar el plan de la empresa (nunca pagó: puede tener un plan de cortesía).
 * Con período pagado vigente rige el plan contratado; vencido y dentro de la gracia, también (cobro en reintento, no si canceló); si no, gratuito.
 */
export function planVigente(s, ahora = new Date()) {
  if (!s || !s.hasta) return null;
  const hasta = new Date(s.hasta).getTime();
  const t = ahora.getTime();
  if (t <= hasta) return s.plan;
  if (s.estado === "impaga" || s.estado === "activa") return t <= hasta + DIAS_GRACIA * 86400000 ? s.plan : "gratuito";
  return "gratuito";
}
