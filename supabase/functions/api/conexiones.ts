// Lectura y escritura de las conexiones propias de la automotora de la petición en curso (ver conexiones-core.js).
import { CAMPOS_WHATSAPP, CAMPOS_TODOS, CLAVE_CONEXIONES, cifrar, descifrar, validarWhatsapp, validarCorreo, CAMPOS_CORREO, CAMPOS_IA, validarIa, CAMPOS_ADS, validarAds, conexionesCargadas, recordarConexiones, olvidarConexiones } from "./conexiones-core.js";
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
  const [plan, guardadas] = await Promise.all([planDe(sb), leerGuardadas(sb)]);
  // El correo es propio de la empresa en cualquier plan; WhatsApp solo si su plan lo incluye.
  const mods = modulosDe(plan, sb.empresaId);
  const vedado = (k: string) => (CAMPOS_WHATSAPP.includes(k) && !mods.includes("whatsapp")) || (CAMPOS_IA.includes(k) && !mods.includes("ia")) || (CAMPOS_ADS.includes(k) && !mods.includes("ads"));
  recordarConexiones(sb.empresaId, Object.fromEntries(Object.entries(guardadas).filter(([k]) => !vedado(k))));
}

export type DepsConexiones = { sb: any; json: (b: unknown, s?: number) => Response; audit: (accion: string, detalle: Record<string, unknown>) => Promise<void>; webhook: string };

/** Solo el Administrador de una automotora distinta de la primera (index.ts lo comprueba). Las credenciales nunca se devuelven. */
export async function conexionesOp(d: DepsConexiones, op: string, body: any): Promise<Response> {
  const { sb, json } = d;
  const mods = modulosDe(await planDe(sb), sb.empresaId);
  const conWhatsapp = mods.includes("whatsapp");
  const conIa = mods.includes("ia");
  const conAds = mods.includes("ads");
  const sinPlan = () => json({ error: "plan_sin_modulo", detalle: "Tu plan no incluye WhatsApp." }, 403);
  const previo = await leerGuardadas(sb);
  const resumen = (v: Record<string, string>) => ({
    conectado: !!(v.WA_TOKEN && v.WA_PHONE_NUMBER_ID), phoneNumberId: v.WA_PHONE_NUMBER_ID || "", wabaId: v.WA_WABA_ID || "",
    tieneToken: !!v.WA_TOKEN, tieneSecreto: !!v.WA_APP_SECRET, webhook: d.webhook,
    // El token de verificación lo genera Pista y se muestra para copiarlo en Meta.
    verifyToken: v.WA_VERIFY_TOKEN || "", whatsappDisponible: conWhatsapp, iaDisponible: conIa, adsDisponible: conAds,
    ads: { conectada: !!(v.META_ADS_TOKEN && v.META_AD_ACCOUNT_ID), cuenta: v.META_AD_ACCOUNT_ID || "", tieneToken: !!v.META_ADS_TOKEN, tieneTokenLeads: !!v.META_LEADS_TOKEN, claveGoogle: v.GOOGLE_ADS_LEAD_KEY || "" }, ia: { conectada: !!v.ANTHROPIC_API_KEY },
    correo: { conectado: !!(v.RESEND_API_KEY && v.MAIL_FROM), desde: v.MAIL_FROM || "", tieneClave: !!v.RESEND_API_KEY },
  });
  const guardar = async (valores: Record<string, string>) => {
    const limpio = Object.fromEntries(CAMPOS_TODOS.filter((k) => valores[k]).map((k) => [k, valores[k]]));
    const g = await sb.from("kv_store").upsert({ key: CLAVE_CONEXIONES, value: await cifrar(secreto(), sb.empresaId, limpio), shared: false, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (g.error) throw g.error;
    olvidarConexiones();
    return limpio;
  };

  if (op === "conexiones.get") {
    // La primera vez se crea el token de verificación, para poder configurar Meta antes de guardar lo demás.
    const actual = previo.WA_VERIFY_TOKEN || !conWhatsapp ? previo : await guardar({ ...previo, WA_VERIFY_TOKEN: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("") });
    return json(resumen(actual));
  }
  if (op === "conexiones.guardar_ads" || op === "conexiones.quitar_ads") {
    if (!conAds) return json({ error: "plan_sin_modulo", detalle: "Tu plan no incluye la conexión con Ads." }, 403);
    if (op === "conexiones.quitar_ads") {
      const valores = await guardar(Object.fromEntries(Object.entries(previo).filter(([k]) => !CAMPOS_ADS.includes(k) || k === "GOOGLE_ADS_LEAD_KEY")));
      await d.audit("conexion.ads_quitar", {});
      return json(resumen(valores));
    }
    const r = validarAds(body.datos, previo);
    if (!r.ok) return json({ error: r.error }, 400);
    const valores = await guardar({ ...previo, ...r.value, GOOGLE_ADS_LEAD_KEY: previo.GOOGLE_ADS_LEAD_KEY || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("") });
    await d.audit("conexion.ads", { cuenta: valores.META_AD_ACCOUNT_ID });
    return json(resumen(valores));
  }
  if (op === "conexiones.guardar_ia" || op === "conexiones.quitar_ia") {
    if (!conIa) return json({ error: "plan_sin_modulo", detalle: "Tu plan no incluye el asistente con IA." }, 403);
    if (op === "conexiones.quitar_ia") {
      const valores = await guardar(Object.fromEntries(Object.entries(previo).filter(([k]) => !CAMPOS_IA.includes(k))));
      await d.audit("conexion.ia_quitar", {});
      return json(resumen(valores));
    }
    const r = validarIa(body.datos, previo);
    if (!r.ok) return json({ error: r.error }, 400);
    const valores = await guardar({ ...previo, ...r.value });
    await d.audit("conexion.ia", {});
    return json(resumen(valores));
  }
  if (op === "conexiones.guardar_correo") {
    const r = validarCorreo(body.datos, previo);
    if (!r.ok) return json({ error: r.error }, 400);
    const valores = await guardar({ ...previo, ...r.value });
    await d.audit("conexion.correo", { remitente: valores.MAIL_FROM });
    return json(resumen(valores));
  }
  if (op === "conexiones.quitar_correo") {
    const valores = await guardar(Object.fromEntries(Object.entries(previo).filter(([k]) => !CAMPOS_CORREO.includes(k))));
    await d.audit("conexion.correo_quitar", {});
    return json(resumen(valores));
  }
  if (op === "conexiones.guardar") {
    if (!conWhatsapp) return sinPlan();
    const r = validarWhatsapp(body.datos, previo);
    if (!r.ok) return json({ error: r.error }, 400);
    const valores = await guardar({ ...previo, ...r.value });
    await d.audit("conexion.whatsapp", { numero: valores.WA_PHONE_NUMBER_ID });
    return json(resumen(valores));
  }
  if (op === "conexiones.quitar") {
    if (!conWhatsapp) return sinPlan();
    const valores = await guardar(Object.fromEntries(Object.entries(previo).filter(([k]) => k === "WA_VERIFY_TOKEN" || !CAMPOS_WHATSAPP.includes(k))));
    await d.audit("conexion.whatsapp_quitar", {});
    return json(resumen(valores));
  }
  return json({ error: "unknown_op" }, 400);
}
