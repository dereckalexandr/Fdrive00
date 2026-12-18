// Alta y edición de automotoras (Fase 5). Lógica pura: se prueba sin red.
import { PLANES } from "./planes-core.js";

export const ESTADOS_EMPRESA = ["prueba", "activa", "suspendida"];
export const CODIGO_EMPRESA = /^[a-z0-9][a-z0-9_-]{1,39}$/;

/** Código de ingreso de una automotora: 6 dígitos aleatorios (100000–999999), sin ceros a la izquierda. */
export const CODIGO_INGRESO = /^[1-9][0-9]{5}$/;
export function generarCodigoIngreso() {
  // Rechazo de los valores que sesgarían el reparto (2^32 no es múltiplo de 900000).
  const lim = 4294967296 - (4294967296 % 900000);
  for (;;) { const n = crypto.getRandomValues(new Uint32Array(1))[0]; if (n < lim) return String(100000 + (n % 900000)); }
}

const texto = (v, max) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

export function validarAltaEmpresa(d) {
  const x = d || {};
  const codigo = String(x.codigo ?? "").trim().toLowerCase();
  if (!CODIGO_EMPRESA.test(codigo)) return { ok: false, error: "codigo_invalido" };
  const nombre = texto(x.nombre, 80);
  if (nombre.length < 2) return { ok: false, error: "nombre_invalido" };
  const plan = String(x.plan ?? "");
  if (!PLANES[plan]) return { ok: false, error: "plan_invalido" };
  const estado = x.estado === undefined ? "prueba" : String(x.estado);
  if (!ESTADOS_EMPRESA.includes(estado) || estado === "suspendida") return { ok: false, error: "estado_invalido" };
  const adminEmail = String(x.adminEmail ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || adminEmail.length > 120) return { ok: false, error: "correo_invalido" };
  const local = texto(x.local, 60) || "Casa matriz";
  if (local.length < 2) return { ok: false, error: "nombre_invalido" };
  return { ok: true, value: { codigo, nombre, plan, estado, adminEmail, local } };
}

export function validarCambioEmpresa(d) {
  const x = d || {};
  const cambios = {};
  if (x.nombre !== undefined) { const n = texto(x.nombre, 80); if (n.length < 2) return { ok: false, error: "nombre_invalido" }; cambios.nombre = n; }
  if (x.plan !== undefined) { if (!PLANES[x.plan]) return { ok: false, error: "plan_invalido" }; cambios.plan = x.plan; }
  if (x.estado !== undefined) { if (!ESTADOS_EMPRESA.includes(x.estado)) return { ok: false, error: "estado_invalido" }; cambios.estado = x.estado; }
  if (Object.keys(cambios).length === 0) return { ok: false, error: "sin_cambios" };
  return { ok: true, value: cambios };
}
