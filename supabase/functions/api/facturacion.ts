// Cobro de los planes Pro y Enterprise con Flow (flow.cl): suscripción mensual con tarjeta inscrita una sola vez.
// Las credenciales (FLOW_API_KEY, FLOW_SECRET_KEY; FLOW_SANDBOX=1 para pruebas) son DE LA PLATAFORMA: es Pista quien cobra a las automotoras,
// por eso se leen directo del entorno (no por empresa) y esto solo corre para empresas distintas de la primera.
// El estado real siempre se lee de Flow (subscription/get): los avisos que llegan a las direcciones públicas no se creen, solo disparan una sincronización.
import { PLANES_DE_PAGO, preciosVisibles, montoConIva, planFlowId, firmarFlow, evaluarSuscripcion, estadoFactura, fechaFlow, planVigente } from "./facturacion-core.js";

const env = (k: string) => String((globalThis as any).Deno.env.get(k) ?? "");
export const flowDisponible = () => !!env("FLOW_API_KEY") && !!env("FLOW_SECRET_KEY");
const base = () => (env("FLOW_SANDBOX") === "1" ? "https://sandbox.flow.cl/api" : "https://www.flow.cl/api");
const urlFuncion = () => `${env("SUPABASE_URL").replace(/[/]+$/, "")}/functions/v1/api`;
const urlApp = () => env("APP_URL").replace(/[/]+$/, "");

class ErrorFlow extends Error {
  codigo: number;
  constructor(codigo: number, mensaje: string) { super(mensaje); this.codigo = codigo; }
}

/** Llamada firmada a la API de Flow. GET: parámetros en la dirección; POST: formulario. Devuelve el JSON. */
async function flow(ruta: string, metodo: "GET" | "POST", params: Record<string, string | number> = {}): Promise<any> {
  const todos: Record<string, string | number> = { apiKey: env("FLOW_API_KEY"), ...params };
  const s = await firmarFlow(todos, env("FLOW_SECRET_KEY"));
  const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(todos).map(([k, v]) => [k, String(v)])), s });
  const res = metodo === "GET"
    ? await fetch(`${base()}/${ruta}?${q}`)
    : await fetch(`${base()}/${ruta}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: q });
  let data: any = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) throw new ErrorFlow(Number(data?.code ?? res.status), String(data?.message ?? `Flow ${res.status}`));
  return data;
}

export type DepsFacturacion = {
  sb: any;
  json: (b: unknown, s?: number) => Response;
  audit: (accion: string, detalle: Record<string, unknown>) => Promise<void>;
  /** Para las tareas que recorren todas las empresas. */
  enEmpresa: <T>(empresaId: string, fn: () => Promise<T>) => Promise<T>;
  /** Vacía la memoria de empresas (el plan cambió). */
  olvidar: () => void;
  base: string;
};

const AHORA = () => new Date();

async function leerSusc(sb: any) {
  const r = await sb.from("suscripciones").select("*").eq("empresa_id", sb.empresaId).maybeSingle();
  if (r.error) throw r.error;
  return r.data as any | null;
}
async function guardarSusc(sb: any, cambios: Record<string, unknown>) {
  const r = await sb.from("suscripciones").update({ ...cambios, actualizado_en: new Date().toISOString() }).eq("empresa_id", sb.empresaId);
  if (r.error) throw r.error;
}

/** Aplica a la empresa el plan que corresponde según su suscripción (solo si alguna vez pagó). */
async function aplicarPlan(d: DepsFacturacion, s: any) {
  const debe = planVigente(s, AHORA());
  if (!debe) return;
  const e = await d.sb.from("empresas").select("plan, codigo").eq("id", d.sb.empresaId).maybeSingle();
  if (e.error) throw e.error;
  if (!e.data || e.data.plan === debe) return;
  const u = await d.sb.from("empresas").update({ plan: debe }).eq("id", d.sb.empresaId);
  if (u.error) throw u.error;
  d.olvidar();
  await d.audit("facturacion.plan_aplicado", { desde: e.data.plan, hacia: debe });
}

/** Lee la suscripción en Flow y deja al día estado, fechas, historial de cobros y plan de la empresa. */
export async function sincronizar(d: DepsFacturacion): Promise<any | null> {
  const s = await leerSusc(d.sb);
  if (!s) return null;
  if (s.flow_subscription_id && flowDisponible()) {
    const sub = await flow("subscription/get", "GET", { subscriptionId: s.flow_subscription_id });
    const ev = evaluarSuscripcion(sub);
    for (const f of Array.isArray(sub?.invoices) ? sub.invoices : []) {
      const fila = {
        empresa_id: d.sb.empresaId, flow_invoice_id: String(f.id), monto_clp: Math.round(Number(f.amount) || 0), estado: estadoFactura(f.status),
        periodo_desde: fechaFlow(f.period_start)?.toISOString() ?? null, periodo_hasta: fechaFlow(f.period_end)?.toISOString() ?? null,
        intentos: Number(f.attemp_count) || 0, error: Number(f.error) === 1 ? String(f.errorDescription ?? "").slice(0, 200) : null, actualizado_en: new Date().toISOString(),
      };
      const g = await d.sb.from("cobros_suscripcion").upsert(fila, { onConflict: "empresa_id,flow_invoice_id" });
      if (g.error) throw g.error;
    }
    await guardarSusc(d.sb, { estado: ev.estado, hasta: ev.hasta?.toISOString() ?? s.hasta, proximo_cobro: ev.proximoCobro?.toISOString() ?? null, ultimo_error: ev.error });
  }
  const actual = await leerSusc(d.sb);
  await aplicarPlan(d, actual);
  return actual;
}

const vista = (s: any) => s && ({ plan: s.plan, estado: s.estado, hasta: s.hasta, proximoCobro: s.proximo_cobro, error: s.ultimo_error, tarjetaOk: !!s.tarjeta_ok });

/** Operaciones del administrador de una automotora (no de la primera). */
export async function facturacionOp(d: DepsFacturacion & { nombre: string; codigo: string; correoAdmin: string }, op: string, body: any): Promise<Response> {
  const { sb, json } = d;
  if (sb.empresaId === d.base) return json({ error: "empresa_base" }, 409);

  if (op === "facturacion.estado") {
    let s = await leerSusc(sb);
    let aviso: string | null = null;
    try { s = (await sincronizar(d)) ?? s; } catch (e) { console.error("facturacion.sync:", e); aviso = "No se pudo consultar el estado del cobro; se muestra lo último guardado."; }
    const emp = await sb.from("empresas").select("plan").eq("id", sb.empresaId).maybeSingle();
    if (emp.error) throw emp.error;
    const cobros = await sb.from("cobros_suscripcion").select("monto_clp, estado, periodo_desde, periodo_hasta, intentos, error, creado_en").eq("empresa_id", sb.empresaId).order("creado_en", { ascending: false }).limit(12);
    if (cobros.error) throw cobros.error;
    return json({ disponible: flowDisponible(), planActual: emp.data?.plan ?? "gratuito", precios: preciosVisibles(), suscripcion: vista(s), cobros: cobros.data ?? [], aviso });
  }

  if (!flowDisponible()) return json({ error: "cobro_no_disponible" }, 503);

  if (op === "facturacion.iniciar") {
    const plan = String(body.plan ?? "");
    if (!PLANES_DE_PAGO.includes(plan)) return json({ error: "plan_invalido" }, 400);
    let s = await leerSusc(sb);
    if (s && s.plan === plan && (s.estado === "activa" || s.estado === "impaga" || (s.estado === "cancelando"))) return json({ error: "ya_contratado" }, 409);
    // Cliente en Flow (una vez por automotora)
    let customerId = s?.flow_customer_id as string | undefined;
    const correo = String(s?.correo || d.correoAdmin || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return json({ error: "correo_invalido" }, 400);
    if (!customerId) {
      const c = await flow("customer/create", "POST", { name: d.nombre.slice(0, 80), email: correo, externalId: sb.empresaId });
      customerId = String(c.customerId);
    }
    // Plan en Flow (uno por automotora y plan; el aviso de cada cobro llega con la empresa en la dirección)
    const planId = planFlowId(sb.empresaId, plan);
    const monto = montoConIva(plan);
    const cb = `${urlFuncion()}?flow=cobro&empresa=${d.codigo}`;
    let existe = true;
    try { await flow("plans/get", "GET", { planId }); } catch (e) { if (e instanceof ErrorFlow) existe = false; else throw e; }
    if (!existe) await flow("plans/create", "POST", { planId, name: `Pista ${plan === "pro" ? "Pro" : "Enterprise"} · ${d.nombre}`.slice(0, 100), currency: "CLP", amount: monto, interval: 3, interval_count: 1, urlCallback: cb, charges_retries_number: 3, days_until_due: 3 });
    // Si ya tenía otra suscripción activa (cambio de plan), se cancela y se crea la nueva con la misma tarjeta.
    if (s?.flow_subscription_id && s.plan !== plan && s.estado !== "cancelada") {
      try { await flow("subscription/cancel", "POST", { subscriptionId: s.flow_subscription_id, at_period_end: 0 }); } catch (e) { if (!(e instanceof ErrorFlow)) throw e; }
    }
    const fila = { empresa_id: sb.empresaId, plan, estado: "pendiente", correo, flow_customer_id: customerId, flow_plan_id: planId, flow_subscription_id: null, actualizado_en: new Date().toISOString() };
    if (!s) { const i = await sb.from("suscripciones").insert(fila); if (i.error) throw i.error; }
    else { await guardarSusc(sb, { plan, estado: "pendiente", correo, flow_customer_id: customerId, flow_plan_id: planId, flow_subscription_id: null, ultimo_error: null }); }
    s = await leerSusc(sb);
    await d.audit("facturacion.iniciar", { plan });
    if (s.tarjeta_ok) {
      // Ya inscribió su tarjeta antes: se suscribe directo.
      const sus = await flow("subscription/create", "POST", { planId, customerId });
      await guardarSusc(sb, { flow_subscription_id: String(sus.subscriptionId) });
      const act = await sincronizar(d);
      return json({ ok: true, suscripcion: vista(act) });
    }
    const reg = await flow("customer/register", "POST", { customerId, url_return: `${urlFuncion()}?flow=registro&empresa=${d.codigo}` });
    const dest = String(reg.url ?? reg.endpoint ?? "");
    if (!dest || !reg.token) return json({ error: "flow_respuesta_invalida" }, 502);
    return json({ url: `${dest}${dest.includes("?") ? "&" : "?"}token=${encodeURIComponent(String(reg.token))}` });
  }

  if (op === "facturacion.cancelar") {
    const s = await leerSusc(sb);
    if (!s || !s.flow_subscription_id || !["activa", "impaga"].includes(s.estado)) return json({ error: "sin_suscripcion_activa" }, 409);
    await flow("subscription/cancel", "POST", { subscriptionId: s.flow_subscription_id, at_period_end: 1 });
    await guardarSusc(sb, { estado: "cancelando" });
    await d.audit("facturacion.cancelar", { plan: s.plan });
    return json({ ok: true, suscripcion: vista(await sincronizar(d)) });
  }
  return json({ error: "unknown_op" }, 400);
}

const redirigir = (ok: boolean) => new Response(null, { status: 303, headers: { Location: `${urlApp()}/plataforma?facturacion=${ok ? "ok" : "error"}` } });

/** Dirección a la que Flow devuelve al cliente tras inscribir la tarjeta (llega un POST con `token`; se acepta también GET). Dentro del alcance de la empresa. */
export async function retornoRegistro(d: DepsFacturacion, req: Request): Promise<Response> {
  if (!flowDisponible() || d.sb.empresaId === d.base) return new Response("not found", { status: 404 });
  let token = new URL(req.url).searchParams.get("token") || "";
  if (!token && req.method === "POST") { try { token = String((await req.formData()).get("token") ?? ""); } catch { /* sin cuerpo */ } }
  if (!token) return redirigir(false);
  try {
    const s = await leerSusc(d.sb);
    if (!s || !s.flow_customer_id) return redirigir(false);
    const st = await flow("customer/getRegisterStatus", "GET", { token });
    // Solo vale si la tarjeta quedó inscrita Y es el cliente que esta empresa creó (no se confía en lo que traiga la petición).
    if (String(st.customerId) !== String(s.flow_customer_id) || Number(st.status) !== 1) { await guardarSusc(d.sb, { ultimo_error: "No se pudo inscribir la tarjeta." }); return redirigir(false); }
    await guardarSusc(d.sb, { tarjeta_ok: true, ultimo_error: null });
    if (!s.flow_subscription_id) {
      const sus = await flow("subscription/create", "POST", { planId: s.flow_plan_id, customerId: s.flow_customer_id });
      await guardarSusc(d.sb, { flow_subscription_id: String(sus.subscriptionId) });
    }
    await sincronizar(d);
    await d.audit("facturacion.tarjeta_inscrita", { plan: s.plan });
    return redirigir(true);
  } catch (e) { console.error("flow registro:", e); return redirigir(false); }
}

/** Aviso de cobro de Flow: no se confía en su contenido; solo dispara una sincronización contra la API de Flow. */
export async function avisoCobro(d: DepsFacturacion): Promise<Response> {
  if (!flowDisponible() || d.sb.empresaId === d.base) return new Response("not found", { status: 404 });
  try { await sincronizar(d); return new Response("ok"); }
  catch (e) { console.error("flow cobro:", e); return new Response("error", { status: 500 }); }
}

/** Tarea diaria: sincroniza todas las suscripciones (vence planes cancelados o impagos aunque nadie abra el panel). */
export async function cronFacturacion(d: DepsFacturacion): Promise<{ revisadas: number; errores: number }> {
  const r = await d.sb.from("empresas").select("id");
  if (r.error) throw r.error;
  let revisadas = 0, errores = 0;
  for (const e of r.data ?? []) {
    if (e.id === d.base) continue;
    try {
      const hecho = await d.enEmpresa(e.id, async () => (await leerSusc(d.sb)) ? (await sincronizar(d), true) : false);
      if (hecho) revisadas++;
    } catch (err) { errores++; console.error("cronFacturacion:", e.id, err); }
  }
  return { revisadas, errores };
}
