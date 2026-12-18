// Orígenes (páginas web) que pueden hablar con la API desde un navegador. Las peticiones de servidor a servidor (Meta, Google, cron)
// no llevan origen y no dependen de esto. No sustituye a la autenticación: solo evita que páginas ajenas usen la API desde el navegador de otra persona.
const PERMITIDOS = [
  "https://app.pistacrm.com", "https://pistacrm.com", "https://www.pistacrm.com", // Pista (CRM y sitio comercial)
  "https://fdrive02.vercel.app", // sitio público de la primera automotora
];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?$/; // desarrollo en el propio equipo

/** `extra`: lista separada por comas (secreto ORIGENES_PERMITIDOS) para sumar un dominio sin tocar el código. */
export function origenPermitido(origen, extra = "") {
  if (typeof origen !== "string" || !origen) return false;
  if (PERMITIDOS.includes(origen) || LOCAL.test(origen)) return true;
  return String(extra || "").split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean).includes(origen);
}
