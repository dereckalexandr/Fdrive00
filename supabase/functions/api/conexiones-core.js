// Conexiones propias de cada automotora (Fase 4): sus credenciales de WhatsApp, cifradas en la base.
// La primera empresa usa los secretos del servidor; las demás SOLO lo que ellas guardaron: nunca heredan un secreto de la plataforma.
import { esPlataforma, empresaEnCurso } from "./empresa-core.js";

export const CAMPOS_WHATSAPP = ["WA_TOKEN", "WA_PHONE_NUMBER_ID", "WA_WABA_ID", "WA_APP_SECRET", "WA_VERIFY_TOKEN"];
export const CLAVE_CONEXIONES = "empresa::conexiones";

const cargadas = new Map(); // empresaId → { at, valores }
export const conexionesCargadas = (empresaId, ahora = Date.now()) => { const c = cargadas.get(empresaId); return c && ahora - c.at < 30_000 ? c.valores : null; };
export const recordarConexiones = (empresaId, valores, nombre = "", ahora = Date.now()) => cargadas.set(empresaId, { at: ahora, valores, nombre });
export const olvidarConexiones = () => cargadas.clear();

/** Variable de una integración para la empresa de la petición en curso. */
export function envEmpresa(nombre) {
  const servidor = () => globalThis.Deno?.env.get(nombre) ?? "";
  // La versión de la API de Meta es de la plataforma y no es un secreto.
  if (esPlataforma() || nombre === "WA_GRAPH_VERSION") return servidor();
  return cargadas.get(empresaEnCurso())?.valores[nombre] ?? "";
}

/** Remitente de los correos: la dirección de la plataforma con el nombre de la automotora («Auto Luna vía Pista <avisos@…>»). */
export function remitenteEmpresa(mailFrom, nombre) {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>\s]+@[^<>\s]+)>\s*$/.exec(String(mailFrom || "")) || [];
  const direccion = m[2] || (/^[^<>\s]+@[^<>\s]+$/.test(String(mailFrom || "").trim()) ? String(mailFrom).trim() : "");
  const plataforma = (m[1] || "Pista").trim() || "Pista";
  if (!direccion) return "";
  const limpio = String(nombre || "").replace(/[<>",;\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return `${limpio ? `${limpio} vía ${plataforma}` : plataforma} <${direccion}>`;
}
/** Nombre de la automotora de la petición en curso (solo las que no son la primera; la primera usa MAIL_FROM tal cual). */
export const nombreEmpresaEnCurso = () => (esPlataforma() ? "" : cargadas.get(empresaEnCurso())?.nombre ?? "");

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
