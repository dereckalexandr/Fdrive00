// Lectura y escritura de las conexiones propias de la automotora de la petición en curso (ver conexiones-core.js).
import { CAMPOS_WHATSAPP, CLAVE_CONEXIONES, cifrar, descifrar, validarWhatsapp, conexionesCargadas, recordarConexiones, olvidarConexiones } from "./conexiones-core.js";
import { planDe, modulosDe } from "./planes-core.js";

const secreto = () => String((globalThis as any).Deno.env.get("SESSION_SECRET") ?? "");

async function leerGuardadas(sb: any): Promise<Record<string, string>> {
  const g = await sb.from("kv_store").select("value").eq("key", CLAVE_CONEXIONES).maybeSingle();
  if (g.error) throw g.error;
  return g.data ? await descifrar(secreto(), sb.empresaId, g.data.value) : {};
}

/** Deja disponibles las credenciales de la empresa para esta petición. Sin WhatsApp en el plan, no se usa ninguna. */
export async function cargarConexiones(sb: any) {
  if (conexionesCargadas(sb.empresaId)) return;
  const [plan, n, e] = await Promise.all([
    planDe(sb),
    sb.from("config_negocio").select("valor").eq("clave", "sitio_nombre").maybeSingle(),
    sb.from("empresas").select("nombre").eq("id", sb.empresaId).maybeSingle(),
  ]);
  const conWhatsapp = modulosDe(plan, sb.empresaId).includes("whatsapp");
  // El nombre sirve de remitente de los correos (nunca el de otra empresa: si no hay, queda el de la plataforma).
  recordarConexiones(sb.empresaId, conWhatsapp ? await leerGuardadas(sb) : {}, String(n.data?.valor || e.data?.nombre || ""));
}

export type DepsConexiones = { sb: any; json: (b: unknown, s?: number) => Response; audit: (accion: string, detalle: Record<string, unknown>) => Promise<void>; webhook: string };

/** Solo el Administrador de una automotora distinta de la primera (index.ts lo comprueba). Las credenciales nunca se devuelven. */
export async function conexionesOp(d: DepsConexiones, op: string, body: any): Promise<Response> {
  const { sb, json } = d;
  const conWhatsapp = modulosDe(await planDe(sb), sb.empresaId).includes("whatsapp");
  if (!conWhatsapp) return json({ error: "plan_sin_modulo", detalle: "Tu plan no incluye WhatsApp." }, 403);
  const previo = await leerGuardadas(sb);
  const resumen = (v: Record<string, string>) => ({
    conectado: !!(v.WA_TOKEN && v.WA_PHONE_NUMBER_ID), phoneNumberId: v.WA_PHONE_NUMBER_ID || "", wabaId: v.WA_WABA_ID || "",
    tieneToken: !!v.WA_TOKEN, tieneSecreto: !!v.WA_APP_SECRET, webhook: d.webhook,
    // El token de verificación lo genera Pista y se muestra para copiarlo en Meta.
    verifyToken: v.WA_VERIFY_TOKEN || "",
  });
  const guardar = async (valores: Record<string, string>) => {
    const limpio = Object.fromEntries(CAMPOS_WHATSAPP.filter((k) => valores[k]).map((k) => [k, valores[k]]));
    const g = await sb.from("kv_store").upsert({ key: CLAVE_CONEXIONES, value: await cifrar(secreto(), sb.empresaId, limpio), shared: false, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (g.error) throw g.error;
    olvidarConexiones();
    return limpio;
  };

  if (op === "conexiones.get") {
    // La primera vez se crea el token de verificación, para poder configurar Meta antes de guardar lo demás.
    const actual = previo.WA_VERIFY_TOKEN ? previo : await guardar({ ...previo, WA_VERIFY_TOKEN: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("") });
    return json(resumen(actual));
  }
  if (op === "conexiones.guardar") {
    const r = validarWhatsapp(body.datos, previo);
    if (!r.ok) return json({ error: r.error }, 400);
    const valores = await guardar({ ...previo, ...r.value });
    await d.audit("conexion.whatsapp", { numero: valores.WA_PHONE_NUMBER_ID });
    return json(resumen(valores));
  }
  if (op === "conexiones.quitar") {
    const valores = await guardar({ WA_VERIFY_TOKEN: previo.WA_VERIFY_TOKEN });
    await d.audit("conexion.whatsapp_quitar", {});
    return json(resumen(valores));
  }
  return json({ error: "unknown_op" }, 400);
}
