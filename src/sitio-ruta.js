// Automotora del sitio público según la dirección: «/a/<código>/…». Sin ese prefijo es el sitio de la primera empresa.
export const codigoSitio = (ruta = typeof window === "undefined" ? "" : window.location.pathname) => (/^\/a\/([a-z0-9][a-z0-9_-]{1,39})(?:\/|$)/i.exec(ruta)?.[1] ?? "").toLowerCase();
export const baseSitio = () => (codigoSitio() ? `/a/${codigoSitio()}` : "");
