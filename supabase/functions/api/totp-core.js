// Segundo factor por aplicación de autenticación (TOTP, RFC 6238: HMAC-SHA1, 30 s, 6 dígitos). Funciona con Google Authenticator,
// Microsoft Authenticator, Authy, 1Password, etc. Lógica pura (sin red ni base): se prueba con los vectores del RFC.

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const PERIODO_S = 30;
export const DIGITOS = 6;

export function aBase32(bytes) {
  let bits = 0, valor = 0, out = "";
  for (const b of bytes) {
    valor = (valor << 8) | b; bits += 8;
    while (bits >= 5) { out += ALFABETO[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALFABETO[(valor << (5 - bits)) & 31];
  return out;
}
export function deBase32(texto) {
  const limpio = String(texto || "").toUpperCase().replace(/[\s=-]/g, "");
  if (!/^[A-Z2-7]*$/.test(limpio)) throw new Error("base32_invalido");
  let bits = 0, valor = 0; const out = [];
  for (const c of limpio) {
    valor = (valor << 5) | ALFABETO.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

/** Secreto nuevo de 160 bits (lo que recomienda el RFC) en base32. */
export const generarSecreto = () => aBase32(crypto.getRandomValues(new Uint8Array(20)));

/** Código de un paso de tiempo (contador). */
export async function codigoDePaso(secretoB32, paso, digitos = DIGITOS) {
  const clave = await crypto.subtle.importKey("raw", deBase32(secretoB32), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const msg = new Uint8Array(8);
  let p = BigInt(paso);
  for (let i = 7; i >= 0; i--) { msg[i] = Number(p & 0xffn); p >>= 8n; }
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", clave, msg));
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digitos).padStart(digitos, "0");
}
export const pasoActual = (ahoraMs = Date.now()) => Math.floor(ahoraMs / 1000 / PERIODO_S);

/**
 * Comprueba un código con tolerancia de ±1 paso (reloj del teléfono algo desfasado). `ultimoPaso`: el último paso ya usado con éxito;
 * un código de ese paso o de uno anterior se rechaza (un mismo código no sirve dos veces). Devuelve { ok, paso }.
 */
export async function verificarTotp(secretoB32, codigo, ahoraMs = Date.now(), ultimoPaso = -1) {
  const c = String(codigo ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return { ok: false, paso: -1 };
  const ahora = pasoActual(ahoraMs);
  let acierto = -1;
  for (const p of [ahora - 1, ahora, ahora + 1]) {
    // Se recorren los tres siempre (sin cortar al primero) para no filtrar por tiempo cuál coincidió.
    if (iguales(await codigoDePaso(secretoB32, p), c) && p > ultimoPaso && p > acierto) acierto = p;
  }
  return acierto >= 0 ? { ok: true, paso: acierto } : { ok: false, paso: -1 };
}
function iguales(a, b) { let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }

/** Dirección que lee la aplicación de autenticación (también se muestra como QR). */
export function uriOtpauth({ secreto, cuenta, emisor }) {
  const e = encodeURIComponent(emisor);
  return `otpauth://totp/${e}:${encodeURIComponent(cuenta)}?secret=${secreto}&issuer=${e}&algorithm=SHA1&digits=${DIGITOS}&period=${PERIODO_S}`;
}

/* ---------- códigos de respaldo (por si se pierde el teléfono): de un solo uso ---------- */
const LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generarCodigosRespaldo(n = 8) {
  return Array.from({ length: n }, () => {
    const r = crypto.getRandomValues(new Uint8Array(10));
    const s = Array.from(r, (b) => LETRAS[b % LETRAS.length]).join("");
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}
export const normalizarCodigoRespaldo = (t) => String(t ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const pareceCodigoRespaldo = (t) => normalizarCodigoRespaldo(t).length === 10;
/** Huella de un código de respaldo (tienen suficiente entropía: basta un SHA-256 con el secreto del servidor). */
export async function huellaCodigo(secretoServidor, codigo) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${secretoServidor}|respaldo|${normalizarCodigoRespaldo(codigo)}`)));
  return Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
