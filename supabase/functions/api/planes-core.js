// Planes y límites (Fase 3 multiempresa). Límites aprobados por el usuario el 2026-12-16.
// null = sin límite. Los cupos de almacenamiento son bajos mientras Supabase esté en el plan Gratis (1 GB de archivos en total).

import { EMPRESA_BASE } from "./empresa-core.js";

const MB = 1024 * 1024;

export const PLANES = {
  gratuito: { nombre: "Gratuito", locales: 1, usuarios: 3, vehiculos: 30, bytes: 100 * MB, modulos: [] },
  pro: { nombre: "Pro", locales: 3, usuarios: 15, vehiculos: 200, bytes: 500 * MB, modulos: ["whatsapp", "marketing"] },
  enterprise: { nombre: "Enterprise", locales: null, usuarios: null, vehiculos: null, bytes: null, modulos: ["whatsapp", "marketing", "ia", "ads", "portales"] },
};

const NOMBRES_MODULO = { whatsapp: "WhatsApp", marketing: "Marketing y RRSS", ia: "el asistente con IA", ads: "la conexión con Meta y Google Ads" };
const RECURSOS = {
  locales: { tabla: "locales", uno: "local", varios: "locales" },
  usuarios: { tabla: "usuarios", uno: "usuario activo", varios: "usuarios activos" },
  vehiculos: { tabla: "vehiculos", uno: "vehículo en inventario", varios: "vehículos en inventario" },
};

// WhatsApp ya se puede conectar por empresa (conexiones-core.js); lo demás todavía no.
const CON_CREDENCIALES_PROPIAS = ["ia", "ads", "portales"];
/** Módulos disponibles: los del plan, menos los que necesitan credenciales propias en una empresa que aún no puede conectarlas. */
export function modulosDe(plan, empresaId) {
  const m = planPorNombre(plan).modulos;
  return !empresaId || empresaId === EMPRESA_BASE ? m : m.filter((x) => !CON_CREDENCIALES_PROPIAS.includes(x));
}
export const mensajeFaltaConexion = (modulo) => `Todavía no se puede conectar ${NOMBRES_MODULO[modulo] || modulo} para tu empresa. Estará disponible pronto.`;

export const planPorNombre = (p) => PLANES[p] || PLANES.gratuito;

/** Módulo del plan que necesita una operación; null si está en todos los planes. */
export function moduloDeOp(op) {
  const o = String(op || "");
  if (o.startsWith("marketing.ads.") || o.startsWith("marketing.leads.")) return "ads";
  if (o.startsWith("marketing.")) return "marketing";
  if (o.startsWith("wa.")) return "whatsapp";
  return null;
}

export const mensajeSinModulo = (plan, modulo) => `Tu plan ${planPorNombre(plan).nombre} no incluye ${NOMBRES_MODULO[modulo] || modulo}.`;

export function mensajeLimite(plan, recurso) {
  const p = planPorNombre(plan);
  if (recurso === "bytes") return `Tu plan ${p.nombre} permite hasta ${Math.round(p.bytes / MB)} MB de fotos y documentos, y ya no queda espacio.`;
  const r = RECURSOS[recurso];
  return `Tu plan ${p.nombre} permite hasta ${p[recurso]} ${p[recurso] === 1 ? r.uno : r.varios}.`;
}

// El plan cambia muy poco: se recuerda un minuto por empresa para no sumar un viaje a la base en cada operación.
const recordados = new Map();
const VIGENCIA_MS = 60_000;
export const olvidarPlanes = () => recordados.clear();

/** Nombre del plan de la empresa del cliente acotado. Un cliente sin empresa (pruebas unitarias) no tiene límites. */
export async function planDe(sb) {
  const id = sb.empresaId;
  if (!id) return "enterprise";
  const hit = recordados.get(id);
  if (hit && Date.now() - hit.en < VIGENCIA_MS) return hit.plan;
  const { data, error } = await sb.from("empresas").select("plan").eq("id", id).maybeSingle();
  if (error) throw error;
  const plan = data && PLANES[data.plan] ? data.plan : "gratuito";
  recordados.set(id, { plan, en: Date.now() });
  return plan;
}

/** null si cabe uno más; si no, el mensaje para la persona. Cuenta solo los activos. */
export async function sinCupo(sb, recurso) {
  const plan = await planDe(sb);
  const maximo = PLANES[plan][recurso];
  if (maximo === null) return null;
  const { tabla } = RECURSOS[recurso];
  const { count, error } = await sb.from(tabla).select("id", { count: "exact", head: true }).eq("activo", true);
  if (error) throw error;
  return (count ?? 0) >= maximo ? mensajeLimite(plan, recurso) : null;
}

/** null si el archivo cabe. Si la función SQL aún no existe, no se bloquea (se informa en el registro). */
export async function sinEspacio(sb, carpeta, nuevos) {
  const plan = await planDe(sb);
  const maximo = PLANES[plan].bytes;
  if (maximo === null) return null;
  const { data, error } = await sb.rpc("bytes_de_carpeta", { p_carpeta: carpeta });
  if (error) { console.error("planes: no se pudo medir el almacenamiento:", error.message); return null; }
  return Number(data || 0) + nuevos > maximo ? mensajeLimite(plan, "bytes") : null;
}
