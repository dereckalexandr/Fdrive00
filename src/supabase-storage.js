/**
 * ALMACENAMIENTO REAL CON SUPABASE (vía Edge Function)
 * ----------------------------------------------------------------
 * El navegador YA NO accede a la tabla kv_store directamente (el acceso
 * anónimo está bloqueado por RLS). Todo pasa por la Edge Function "api"
 * (supabase/functions/api), que valida la sesión y decide qué puede leer
 * o escribir cada perfil.
 *
 * Mantiene la misma "forma" de API que espera App.jsx
 * (`window.storage.get/set/list/delete`) y agrega `window.auth` con las
 * operaciones de inicio de sesión. La sesión vive solo en memoria: al
 * recargar la página hay que volver a ingresar.
 * ----------------------------------------------------------------
 */
import { setMarca } from "./marca.js";
import { conCache, limpiarTodo, anotarLectura, olvidarAprendido, esLecturaCacheable, estaLista } from "./cache-cliente.js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export function hasSupabaseConfig() {
  return Boolean(supabaseUrl && supabaseAnonKey);
}

let sessionToken = null;

// La sesión se guarda en sessionStorage: sobrevive a recargar la página, pero se borra al cerrar la pestaña o el navegador
// (no queda guardada de forma permanente en el dispositivo). El token vence solo en el servidor (8 a 12 horas).
const CLAVE_SESION = "df-sesion";
const abrirSesionAdmin = (token) => {
  limpiarTodo(); olvidarAprendido();
  sessionToken = token;
  guardarSesion({ tipo: "admin", token });
  cargarMarca();
};
const guardarSesion = (datos) => { try { sessionStorage.setItem(CLAVE_SESION, JSON.stringify(datos)); } catch (e) { /* modo privado o sin almacenamiento: se pide ingresar de nuevo al recargar */ } };
const leerSesion = () => { try { return JSON.parse(sessionStorage.getItem(CLAVE_SESION) || "null"); } catch (e) { return null; } };
export function olvidarSesion() {
  limpiarTodo(); olvidarAprendido(); setMarca(null);
  try { sessionStorage.removeItem(CLAVE_SESION); sessionStorage.removeItem("df-pantalla"); Object.keys(sessionStorage).filter((k) => k.startsWith("df-tab-")).forEach((k) => sessionStorage.removeItem(k)); } catch (e) { /* nada que borrar */ }
}

const TIEMPO_MAX_MS = 45_000;

async function call(payload) {
  // Si el servidor no responde en 45 s se corta (antes la pantalla podía quedar esperando para siempre).
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIEMPO_MAX_MS);
  let res;
  try {
    res = await fetch(`${supabaseUrl}/functions/v1/api`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: supabaseAnonKey },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
  } catch (e) {
    throw e && e.name === "AbortError" ? new Error("timeout") : e;
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* respuesta sin cuerpo */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `http_${res.status}`);
    err.status = res.status;
    if (data && data.detalle) err.detalle = data.detalle;
    throw err;
  }
  return data;
}

/** Nombre y logo de la automotora de la sesión. Mientras no llegan, no se muestra ninguna marca. */
function cargarMarca() {
  setMarca({});
  const token = sessionToken;
  call({ action: "marca", token }).then((m) => { if (token === sessionToken) setMarca(m); }).catch((e) => {
    // Servidor aún sin esta consulta (se desplegó antes la web): rige la marca de la primera empresa. Otro fallo: documentos sin nombre.
    if (token === sessionToken && e && e.message === "unknown_action") setMarca(null);
  });
}

async function kv(op, extra, retry = true) {
  try {
    return await call({ action: "kv", token: sessionToken, op, ...extra });
  } catch (e) {
    if (e.status === 401 && retry) {
      olvidarSesion();
      window.dispatchEvent(new Event("df-session-expired"));
    }
    throw e;
  }
}

const supabaseStorage = {
  async get(key, shared = false) {
    try {
      const { value } = await kv("get", { key });
      if (value === null || value === undefined) return null;
      return { key, value, shared };
    } catch (e) {
      console.error("storage.get error:", e.message);
      return null;
    }
  },

  async set(key, value, shared = false) {
    try {
      await kv("set", { key, value });
      return { key, value, shared };
    } catch (e) {
      console.error("storage.set error:", e.message);
      return null;
    }
  },

  async delete(key, shared = false) {
    try {
      await kv("delete", { key });
      return { key, deleted: true, shared };
    } catch (e) {
      console.error("storage.delete error:", e.message);
      return null;
    }
  },

  async list(prefix = "", shared = false) {
    try {
      const { keys } = await kv("list", { prefix });
      return { keys, prefix, shared };
    } catch (e) {
      console.error("storage.list error:", e.message);
      return null;
    }
  },
};

// Llamadas reales al servidor (sin caché). Las del objeto de abajo pasan primero por la caché del navegador (cache-cliente.js).
const crmDirecto = async (op, params = {}) => {
    try {
      return await call({ action: "crm", token: sessionToken, op, ...params });
    } catch (e) {
      if (e.status === 401) { olvidarSesion(); window.dispatchEvent(new Event("df-session-expired")); }
      throw e;
    }
};
const ventasDirecto = async (op, params = {}) => {
    try {
      // Las consultas de solo lectura se reintentan si la conexión se corta (por ejemplo, cuando la función se está reiniciando).
      const esLectura = /(^|\.)(list|get|cola|resumen|equipo|pendientes|mios|catalogos|mias)$/.test(op);
      for (let intento = 0; ; intento++) {
        try { return await call({ action: "ventas", token: sessionToken, op, ...params }); }
        catch (e) {
          const sinRespuesta = e && !e.status && /failed to fetch|load failed|networkerror|timeout/i.test(String(e.message));
          if (!(esLectura && sinRespuesta && intento < 2)) throw e;
          await new Promise((r) => setTimeout(r, 700 * (intento + 1)));
        }
      }
    } catch (e) {
      if (e.status === 401) { olvidarSesion(); window.dispatchEvent(new Event("df-session-expired")); }
      throw e;
    }
};

// Operaciones de autenticación. Las que fallan lanzan Error con `message`
// = código del servidor (invalid_credentials, invalid_code, too_many_attempts…).
const supabaseAuth = {
  refrescarMarca() { cargarMarca(); },
  async adminStatus(empresa) {
    try { return (await call({ action: "adminStatus", ...(empresa ? { empresa } : {}) })).hasExtra; } catch (e) { return false; }
  },
  // Con segundo factor activo, la clave correcta devuelve { requiere2fa, ticket } y falta el código (adminLogin2fa).
  async adminLogin(email, password, empresa) {
    const r = await call({ action: "adminLogin", email, password, ...(empresa ? { empresa } : {}) });
    if (r.requiere_2fa) return { requiere2fa: true, ticket: r.ticket };
    abrirSesionAdmin(r.token);
    return {};
  },
  async adminLogin2fa(ticket, code) {
    const { token } = await call({ action: "adminLogin2fa", ticket, code });
    abrirSesionAdmin(token);
  },
  async adminSetup({ masterEmail, masterPassword, email, password }) {
    return (await call({ action: "adminSetup", masterEmail, masterPassword, email, password })).recoveryCode;
  },
  async adminRecoverCheck(code, empresa) {
    await call({ action: "adminRecoverCheck", code, ...(empresa ? { empresa } : {}) });
  },
  async adminReset(code, newPassword, empresa) {
    return (await call({ action: "adminReset", code, newPassword, ...(empresa ? { empresa } : {}) })).recoveryCode;
  },
  // Personas del CRM: ingresan con RUT y clave. Devuelve sus datos y permisos.
  // No se guarda la clave para reingresar en silencio: si la sesión vence, se avisa.
  async userLogin(rut, password, empresa) {
    const { token, me } = await call({ action: "userLogin", rut, password, ...(empresa ? { empresa } : {}) });
    limpiarTodo(); olvidarAprendido();
    sessionToken = token;
    guardarSesion({ tipo: "user", token });
    cargarMarca();
    return me;
  },
  /**
   * Al abrir o recargar la página: retoma la sesión guardada si el servidor la sigue aceptando.
   * Devuelve { tipo, me | profile } o null (entonces se muestra el ingreso).
   */
  async restaurar() {
    const g = leerSesion();
    if (!g || !g.token || !g.tipo) return null;
    sessionToken = g.token;
    try {
      cargarMarca();
      if (g.tipo === "user") {
        const { me } = await call({ action: "userMe", token: g.token });
        return { tipo: "user", me };
      }
      if (g.tipo === "admin") {
        await call({ action: "crm", token: g.token, op: "locales.list" });
        return { tipo: "admin" };
      }
    } catch (e) {
      // Sesión vencida o rechazada: se descarta. Si solo fue un corte de red, se conserva para el siguiente intento.
      if (e && e.status === 401) { sessionToken = null; olvidarSesion(); }
      else sessionToken = null;
    }
    return null;
  },
  async userChangePassword(actual, nueva) {
    const r = await call({ action: "userChangePassword", token: sessionToken, actual, nueva });
    // Al cambiar la clave, las demás sesiones se cierran y esta continúa con un token nuevo.
    if (r.token) { sessionToken = r.token; guardarSesion({ tipo: "user", token: r.token }); }
    return r.me;
  },
  // Operaciones del panel de administración del CRM (solo cuenta maestra).
  // Lecturas: se guardan unos segundos y se comparten. Cambios: se ejecutan siempre y vacían la caché.
  async crm(op, params = {}) { return conCache("crm", op, params, () => crmDirecto(op, params), { registrar: anotarLectura }); },
  // Precarga: deja lista una lectura antes de que la pantalla la pida (por ejemplo, al pasar el cursor por un lead). Nunca falla ni molesta.
  precargar(op, params = {}, accion = "ventas") {
    if (!esLecturaCacheable(op) || estaLista(accion, op, params) || !sessionToken) return;
    Promise.resolve().then(() => supabaseAuth[accion](op, params)).catch(() => {});
  },
  async ventas(op, params = {}) { return conCache("ventas", op, params, () => ventasDirecto(op, params), { registrar: anotarLectura }); },
  logout() { sessionToken = null; olvidarSesion(); },
};

export function installSupabaseStorage() {
  window.storage = supabaseStorage;
  window.auth = supabaseAuth;
}
