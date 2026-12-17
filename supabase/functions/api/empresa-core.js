// Punto único de acceso a la base por empresa (Fase 2 multiempresa). Lógica pura: se prueba sin red.
//
// `conEmpresa(sb, empresaId)` devuelve un cliente que se usa igual que el de supabase-js, pero:
//   · select / update / delete agregan `.eq("empresa_id", empresaId)`: nunca ven ni tocan filas de otra automotora;
//   · insert / upsert fuerzan `empresa_id` en cada fila (aunque el código lo traiga distinto);
//   · upsert con `onConflict` usa la clave por empresa (`empresa_id,key`), así dos automotoras pueden repetir la misma clave;
//   · las tablas globales (empresas, patentes_consultadas) pasan sin filtro; `rpc` y `storage` se entregan tal cual
//     (las rutas de Storage llevan su propio espacio por empresa).
// Si el código intenta apuntar a otra empresa por la ruta normal, no puede: la empresa sale de la sesión, no de la petición.

export const EMPRESA_BASE = "df000000-0000-4000-8000-000000000001";
export const TABLAS_GLOBALES = new Set(["empresas", "patentes_consultadas"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esEmpresaId = (v) => typeof v === "string" && UUID.test(v);

// Las integraciones con credenciales de la plataforma (correo, Google Calendar, WhatsApp, Meta/Google Ads) son de la primera empresa.
// Hasta que cada una tenga las suyas (Fase 4), para las demás se tratan como «no configuradas»: así ninguna envía con la identidad de otra.
let empresaActual = () => EMPRESA_BASE;
export const registrarEmpresaActual = (fn) => { empresaActual = fn; };
export const esPlataforma = () => empresaActual() === EMPRESA_BASE;
export const empresaEnCurso = () => empresaActual();

function conEmpresaEnFilas(filas, empresaId) {
  if (Array.isArray(filas)) return filas.map((f) => ({ ...f, empresa_id: empresaId }));
  return { ...filas, empresa_id: empresaId };
}

function claveConEmpresa(onConflict) {
  if (typeof onConflict !== "string" || !onConflict.trim()) return onConflict;
  const cols = onConflict.split(",").map((c) => c.trim()).filter(Boolean);
  return cols.includes("empresa_id") ? cols.join(",") : ["empresa_id", ...cols].join(",");
}

function tablaConEmpresa(tabla, empresaId) {
  return {
    select: (...a) => tabla.select(...a).eq("empresa_id", empresaId),
    insert: (filas, ...r) => tabla.insert(conEmpresaEnFilas(filas, empresaId), ...r),
    upsert: (filas, opts, ...r) => tabla.upsert(conEmpresaEnFilas(filas, empresaId), opts && opts.onConflict ? { ...opts, onConflict: claveConEmpresa(opts.onConflict) } : opts, ...r),
    update: (...a) => tabla.update(...a).eq("empresa_id", empresaId),
    delete: (...a) => tabla.delete(...a).eq("empresa_id", empresaId),
  };
}

export function conEmpresa(sb, empresaId) {
  if (!esEmpresaId(empresaId)) throw new Error("empresa inválida");
  return {
    empresaId,
    base: sb,
    rpc: (...a) => sb.rpc(...a),
    storage: sb.storage,
    from(nombre) {
      const t = sb.from(nombre);
      return TABLAS_GLOBALES.has(nombre) ? t : tablaConEmpresa(t, empresaId);
    },
  };
}

// Un cliente que ya está acotado no se acota de nuevo ni se cambia de empresa.
export const estaAcotado = (c) => !!c && typeof c.empresaId === "string" && "base" in c;
