// Logo de la automotora: un JPEG pequeño en data URL (el navegador lo reduce antes de subirlo). Lógica pura.
export const MAX_LOGO = 150_000; // caracteres (~110 KB)

/** "" quita el logo. Devuelve { ok, value } o { ok: false }. */
export function validarLogo(v) {
  if (v === "" || v === null) return { ok: true, value: "" };
  if (typeof v !== "string" || v.length > MAX_LOGO) return { ok: false };
  if (!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v)) return { ok: false };
  return { ok: true, value: v };
}
