// Conexiones propias de cada automotora (Fase 4): sus credenciales de WhatsApp, cifradas en la base.
// La primera empresa usa los secretos del servidor; las demás SOLO lo que ellas guardaron: nunca heredan un secreto de la plataforma.
import { esPlataforma, empresaEnCurso } from "./empresa-core.js";

export const CAMPOS_WHATSAPP = ["WA_TOKEN", "WA_PHONE_NUMBER_ID", "WA_WABA_ID", "WA_APP_SECRET", "WA_VERIFY_TOKEN"];
export const CAMPOS_CORREO = ["RESEND_API_KEY", "MAIL_FROM"];
export const CAMPOS_IA = ["ANTHROPIC_API_KEY"];
export const CAMPOS_ADS = ["META_AD_ACCOUNT_ID", "META_ADS_TOKEN", "META_LEADS_TOKEN", "GOOGLE_ADS_LEAD_KEY"];
export const CAMPOS_TODOS = [...CAMPOS_WHATSAPP, ...CAMPOS_CORREO, ...CAMPOS_IA, ...CAMPOS_ADS];
export const CLAVE_CONEXIONES = "empresa::conexiones";

const cargadas = new Map(); // empresaId → { at, valores }
export const conexionesCargadas = (empresaId, ahora = Date.now()) => { const c = cargadas.get(empresaId); return c && ahora - c.at < 30_000 ? c.valores : null; };
export const recordarConexiones = (empresaId, valores, ahora = Date.now()) => cargadas.set(empresaId, { at: ahora, valores });
export const olvidarConexiones = () => cargadas.clear();

/** Variable de una integración para la empresa de la petición en curso. */
export function envEmpresa(nombre) {
  const servidor = () => globalThis.Deno?.env.get(nombre) ?? "";
  // La versión de la API de Meta es de la plataforma y no es un secreto.
  if (esPlataforma() || nombre === "WA_GRAPH_VERSION" || nombre === "SUPABASE_URL") return servidor();
  return cargadas.get(empresaEnCurso())?.valores[nombre] ?? "";
}

// Dominios de la plataforma: una automotora no puede enviar desde ellos, solo desde el suyo.
const DOMINIOS_VEDADOS = ["pistacrm.com", "pistacrm.cl", "resend.dev"];
const dominioDe = (direccion) => String(direccion).split("@").pop().toLowerCase();
export const esDominioVedado = (dominio) => DOMINIOS_VEDADOS.some((d) => dominio === d || dominio.endsWith("." + d));
/** Valida el correo propio: clave de su cuenta de Resend y remitente de su dominio («Nombre <avisos@sudominio.cl>»). */
export function validarCorreo(d, previo = {}) {
  const x = d || {};
  const clave = String(x.apiKey ?? "").trim() || previo.RESEND_API_KEY || "";
  const desde = String(x.desde ?? "").trim() || previo.MAIL_FROM || "";
  if (!/^re_[A-Za-z0-9_-]{16,200}$/.test(clave)) return { ok: false, error: "clave_correo_invalida" };
  const m = /^(?:"?([^"<>]{0,60}?)"?\s*)?<([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)>$|^()([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)$/.exec(desde);
  const direccion = m && (m[2] || m[4]);
  if (!direccion) return { ok: false, error: "remitente_invalido" };
  if (esDominioVedado(dominioDe(direccion))) return { ok: false, error: "dominio_de_la_plataforma" };
  const nombre = ((m[1] || "").replace(/[<>",;\r\n]/g, " ").replace(/\s+/g, " ").trim());
  return { ok: true, value: { RESEND_API_KEY: clave, MAIL_FROM: nombre ? `${nombre} <${direccion}>` : direccion } };
}

/** Valida la clave de Anthropic de la automotora (el asistente de WhatsApp se cobra a su cuenta, nunca a la de Pista). */
export function validarIa(d, previo = {}) {
  const clave = String((d || {}).apiKey ?? "").trim() || previo.ANTHROPIC_API_KEY || "";
  if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(clave)) return { ok: false, error: "clave_ia_invalida" };
  return { ok: true, value: { ANTHROPIC_API_KEY: clave } };
}

/** Meta Ads de la automotora: su cuenta publicitaria (solo lectura) y, si quiere, un token propio para leer los formularios de anuncios. */
export function validarAds(d, previo = {}) {
  const x = d || {};
  const t = (k) => String(x[k] ?? "").trim();
  const cuenta = (t("cuenta") || previo.META_AD_ACCOUNT_ID || "").replace(/^act_/i, "");
  const token = t("token") || previo.META_ADS_TOKEN || "";
  const leads = t("tokenLeads") || previo.META_LEADS_TOKEN || "";
  if (!/^\d{5,25}$/.test(cuenta)) return { ok: false, error: "cuenta_ads_invalida" };
  if (!/^[A-Za-z0-9_|.-]{20,600}$/.test(token)) return { ok: false, error: "token_invalido" };
  if (leads && !/^[A-Za-z0-9_|.-]{20,600}$/.test(leads)) return { ok: false, error: "token_invalido" };
  return { ok: true, value: { META_AD_ACCOUNT_ID: cuenta, META_ADS_TOKEN: token, ...(leads ? { META_LEADS_TOKEN: leads } : {}) } };
}

const DIGITOS = /^\d{5,25}$/;
/** Valida lo que escribe el administrador. Un campo vacío conserva lo ya guardado. */
export function validarWhatsapp(d, previo = {}) {
  const x = d || {};
  const t = (k) => String(x[k] ?? "").trim();
  const v = {
    WA_TOKEN: t("token") || previo.WA_TOKEN || "",
    WA_PHONE_NUMBER_ID: t("phoneNumberId") || previo.WA_PHONE_NUMBER_ID || "",
    WA_WABA_ID: t("wabaId") || previo.WA_WABA_ID || "",
    WA_APP_SECRET: t("appSecret") || previo.WA_APP_SECRET || "",
  };
  if (!/^[A-Za-z0-9_|.-]{20,600}$/.test(v.WA_TOKEN)) return { ok: false, error: "token_invalido" };
  if (!DIGITOS.test(v.WA_PHONE_NUMBER_ID)) return { ok: false, error: "numero_invalido" };
  if (v.WA_WABA_ID && !DIGITOS.test(v.WA_WABA_ID)) return { ok: false, error: "cuenta_invalida" };
  if (!/^[a-f0-9]{16,64}$/i.test(v.WA_APP_SECRET)) return { ok: false, error: "secreto_invalido" };
  return { ok: true, value: v };
}

/* ---------- cifrado (AES-GCM con una llave derivada del secreto del servidor) ---------- */
const b64 = (u) => btoa(String.fromCharCode(...u));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function llave(secreto, empresaId) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), "HKDF", false, ["deriveKey"]);
  // La llave depende de la empresa: el texto cifrado de una no se puede abrir copiado en otra.
  return await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("pista-conexiones"), info: new TextEncoder().encode(empresaId) },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function cifrar(secreto, empresaId, valores) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await llave(secreto, empresaId), new TextEncoder().encode(JSON.stringify(valores)));
  return `v1.${b64(iv)}.${b64(new Uint8Array(c))}`;
}
/** {} si no hay nada o no se puede abrir (otra empresa, o se cambió el secreto del servidor: hay que volver a escribirlas). */
export async function descifrar(secreto, empresaId, texto) {
  try {
    const [v, iv, c] = String(texto || "").split(".");
    if (v !== "v1") return {};
    const p = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(iv) }, await llave(secreto, empresaId), deB64(c));
    return JSON.parse(new TextDecoder().decode(p));
  } catch { return {}; }
}
