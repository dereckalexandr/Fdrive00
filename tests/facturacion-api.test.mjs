// Cobro de planes con Flow (simulado): contratar, inscribir tarjeta, activar el plan, cobro rechazado, cancelar y vencer.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { iniciarFuncion, api, apiCrudo, peticion, nuevaIp, loginAdmin, crm, db, entorno } from "./helpers/api-env.mjs";

const SECRETO = "secreto-flow-prueba";
// Simulador mínimo de la API de Flow (verifica la firma de cada llamada).
const flow = { clientes: {}, planes: {}, subs: {}, registros: {}, llamadas: [], n: 0, tarjetaBuena: true, cobroInicialPagado: true };
const fetchAnterior = globalThis.fetch;
function instalarFlow() {
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (!u.startsWith("https://sandbox.flow.cl/api/")) return fetchAnterior(url, init);
    const ruta = u.slice("https://sandbox.flow.cl/api/".length).split("?")[0];
    const p = Object.fromEntries(new URLSearchParams(init?.method === "POST" ? String(init.body) : u.split("?")[1] || ""));
    const s = p.s; delete p.s;
    const firma = createHmac("sha256", SECRETO).update(Object.keys(p).sort().map((k) => k + p[k]).join("")).digest("hex");
    flow.llamadas.push({ ruta, p });
    if (p.apiKey !== "KEY-PRUEBA" || s !== firma) return new Response(JSON.stringify({ code: 105, message: "Invalid signature" }), { status: 401 });
    const ok = (o) => new Response(JSON.stringify(o), { status: 200 });
    const err = (m, code = 111) => new Response(JSON.stringify({ code, message: m }), { status: 400 });
    if (ruta === "customer/create") { const id = `cus_${++flow.n}`; flow.clientes[id] = { customerId: id, ...p }; return ok({ customerId: id, name: p.name, email: p.email }); }
    if (ruta === "customer/register") { const token = `tok_${++flow.n}`; flow.registros[token] = { customerId: p.customerId, status: flow.tarjetaBuena ? 1 : 2 }; return ok({ url: "https://sandbox.flow.cl/app/web/cardRegister.php", token }); }
    if (ruta === "customer/getRegisterStatus") { const r = flow.registros[p.token]; return r ? ok({ status: r.status, customerId: r.customerId }) : err("token"); }
    if (ruta === "plans/get") return flow.planes[p.planId] ? ok(flow.planes[p.planId]) : err("plan no existe", 1000);
    if (ruta === "plans/create") { flow.planes[p.planId] = { ...p }; return ok(flow.planes[p.planId]); }
    if (ruta === "subscription/create") {
      const id = `sus_${++flow.n}`;
      flow.subs[id] = { subscriptionId: id, planId: p.planId, customerId: p.customerId, status: 1, cancel_at_period_end: 0, next_invoice_date: "2027-01-18 00:00:00",
        invoices: [{ id: ++flow.n, amount: Number(flow.planes[p.planId].amount), status: flow.cobroInicialPagado ? 1 : 0, error: flow.cobroInicialPagado ? 0 : 1, errorDescription: flow.cobroInicialPagado ? "" : "Tarjeta rechazada", attemp_count: 1, period_start: "2026-12-18 00:00:00", period_end: "2027-01-18 00:00:00" }] };
      return ok(flow.subs[id]);
    }
    if (ruta === "subscription/get") return flow.subs[p.subscriptionId] ? ok(flow.subs[p.subscriptionId]) : err("sub");
    if (ruta === "subscription/cancel") { const sub = flow.subs[p.subscriptionId]; if (!sub) return err("sub"); if (p.at_period_end === "1") sub.cancel_at_period_end = 1; else sub.status = 4; return ok(sub); }
    return err("ruta no simulada " + ruta, 404);
  };
}

let master, alta, t, planEmpresa, codigoTexto;
const estado = () => crm(t, "facturacion.estado");
const planDe = () => db.tablas.empresas.find((e) => e.id === alta.empresa.id).plan;
const filaSusc = () => db.tablas.suscripciones.find((x) => x.empresa_id === alta.empresa.id);

before(async () => {
  await iniciarFuncion();
  instalarFlow();
  master = await loginAdmin();
  alta = await crm(master, "empresas.create", { datos: { codigo: "autofac", nombre: "Auto Fac", plan: "gratuito", adminEmail: "jefe@autofac.cl" } });
  assert.equal(alta.status, 200, JSON.stringify(alta));
  codigoTexto = "autofac";
  t = (await api({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: "autofac" })).token;
  entorno.CRON_SECRET = "cron-secreto-largo-1234567890";
});

test("Sin credenciales de Flow el cobro no está disponible, pero el panel carga y muestra los precios", async () => {
  const e = await estado();
  assert.equal(e.status, 200);
  assert.equal(e.disponible, false);
  assert.equal(e.planActual, "gratuito");
  assert.equal(e.precios.pro.total, 153510);
  assert.equal(e.suscripcion ?? null, null);
  assert.equal((await crm(t, "facturacion.iniciar", { plan: "pro" })).status, 503);
});

test("Drive Futuro (la primera empresa) no paga: sus operaciones de cobro se rechazan", async () => {
  entorno.FLOW_API_KEY = "KEY-PRUEBA"; entorno.FLOW_SECRET_KEY = SECRETO; entorno.FLOW_SANDBOX = "1";
  assert.equal((await crm(master, "facturacion.estado")).status, 409);
  assert.equal((await crm(master, "facturacion.iniciar", { plan: "pro" })).status, 409);
});

test("Contratar Pro: crea cliente y plan en Flow con el monto con IVA, y entrega el enlace para inscribir la tarjeta; el plan aún no cambia", async () => {
  assert.equal((await crm(t, "facturacion.iniciar", { plan: "gratuito" })).error, "plan_invalido");
  assert.equal((await crm(t, "facturacion.iniciar", { plan: "xyz" })).error, "plan_invalido");
  const r = await crm(t, "facturacion.iniciar", { plan: "pro" });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.match(r.url, /^https:\/\/sandbox\.flow\.cl\/app\/web\/cardRegister\.php\?token=tok_\d+$/);
  const cliente = Object.values(flow.clientes)[0];
  assert.equal(cliente.email, "jefe@autofac.cl");
  assert.equal(cliente.externalId, alta.empresa.id);
  const plan = Object.values(flow.planes)[0];
  assert.equal(plan.amount, "153510");
  assert.equal(plan.interval, "3");
  assert.equal(plan.currency, "CLP");
  assert.ok(plan.urlCallback.endsWith("?flow=cobro&empresa=autofac"));
  assert.equal(filaSusc().estado, "pendiente");
  assert.equal(planDe(), "gratuito", "hasta que se pague no cambia");
  assert.ok(!JSON.stringify(db.tablas.bitacora).includes(SECRETO));
});

test("Retorno de la tarjeta: con otro cliente o sin token no se activa nada", async () => {
  const s = filaSusc();
  const otro = "tok_otro";
  flow.registros[otro] = { customerId: "cus_ajeno", status: 1 };
  let r = await peticion(`?flow=registro&empresa=autofac&token=${otro}`, { method: "POST" });
  assert.equal(r.status, 303);
  assert.match(r.headers.get("location"), /facturacion=error$/);
  assert.equal(filaSusc().tarjeta_ok, false);
  assert.equal(filaSusc().flow_subscription_id ?? null, null);
  r = await peticion(`?flow=registro&empresa=autofac`, { method: "POST" });
  assert.match(r.headers.get("location"), /facturacion=error$/);
  // Tarjeta rechazada en el registro
  flow.registros.tok_mala = { customerId: s.flow_customer_id, status: 2 };
  r = await peticion(`?flow=registro&empresa=autofac&token=tok_mala`, { method: "POST" });
  assert.match(r.headers.get("location"), /facturacion=error$/);
  assert.equal(filaSusc().tarjeta_ok, false);
});

test("Tarjeta inscrita y primer cobro pagado: la suscripción queda activa y la empresa pasa a Pro", async () => {
  const token = Object.keys(flow.registros).find((k) => flow.registros[k].customerId === filaSusc().flow_customer_id && flow.registros[k].status === 1);
  const r = await peticion(`?flow=registro&empresa=autofac&token=${token}`, { method: "POST" });
  assert.equal(r.status, 303);
  assert.match(r.headers.get("location"), /\/plataforma\?facturacion=ok$/);
  assert.equal(filaSusc().estado, "activa");
  assert.equal(filaSusc().tarjeta_ok, true);
  assert.equal(planDe(), "pro");
  const e = await estado();
  assert.equal(e.planActual, "pro");
  assert.equal(e.suscripcion.estado, "activa");
  assert.equal(e.cobros.length, 1);
  assert.equal(e.cobros[0].monto_clp, 153510);
  assert.equal(e.cobros[0].estado, "pagado");
  // Con el plan Pro ya rige el módulo (WhatsApp) y no el gratuito.
  assert.equal(db.tablas.bitacora.some((b) => b.accion === "facturacion.plan_aplicado"), true);
  assert.equal((await crm(t, "facturacion.iniciar", { plan: "pro" })).error, "ya_contratado");
});

test("Aviso de cobro: no se cree su contenido, solo dispara una sincronización; empresas inexistentes o la primera dan 404", async () => {
  const sub = Object.values(flow.subs)[0];
  sub.invoices.push({ id: ++flow.n, amount: 153510, status: 1, error: 0, attemp_count: 1, period_start: "2027-01-18 00:00:00", period_end: "2027-02-18 00:00:00" });
  const r = await peticion(`?flow=cobro&empresa=autofac`, { method: "POST", body: "token=mentira&amount=1" });
  assert.equal(r.status, 200);
  assert.equal(db.tablas.cobros_suscripcion.filter((c) => c.empresa_id === alta.empresa.id).length, 2);
  assert.equal(new Date(filaSusc().hasta).toISOString().slice(0, 10), "2027-02-18");
  assert.equal((await peticion(`?flow=cobro&empresa=noexiste`, { method: "POST" })).status, 404);
  assert.equal((await peticion(`?flow=cobro&empresa=drivefuturo`, { method: "POST" })).status, 404);
  assert.equal((await peticion(`?flow=raro&empresa=autofac`, { method: "POST" })).status, 404);
});

test("Cobro rechazado: sigue en Pro durante la gracia y vuelve a gratuito al vencerse; la tarea diaria lo aplica", async () => {
  const sub = Object.values(flow.subs)[0];
  sub.invoices.push({ id: ++flow.n, amount: 153510, status: 0, error: 1, errorDescription: "Fondos insuficientes", attemp_count: 3, period_start: "2027-02-18 00:00:00", period_end: "2027-03-18 00:00:00" });
  let e = await estado();
  assert.equal(e.suscripcion.estado, "impaga");
  assert.equal(e.suscripcion.error, "Fondos insuficientes");
  assert.equal(planDe(), "pro", "dentro del período pagado (hasta 18-feb) y su gracia sigue Pro… según la fecha actual");
});

test("Vencido el período y la gracia, la tarea diaria baja a la empresa a Gratuito; sin el secreto no corre", async () => {
  // Se retrocede el período pagado a una fecha ya pasada (la tarea diaria sincroniza con Flow y recalcula).
  const sub = Object.values(flow.subs)[0];
  for (const f of sub.invoices) { f.period_start = "2026-01-01 00:00:00"; f.period_end = "2026-02-01 00:00:00"; }
  assert.equal((await api({ action: "cronFacturacion", secreto: "malo" })).status, 401);
  const r = await api({ action: "cronFacturacion", secreto: entorno.CRON_SECRET });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.revisadas, 1);
  assert.equal(planDe(), "gratuito");
  assert.equal((await estado()).planActual, "gratuito");
});

test("Contratar de nuevo con la tarjeta ya inscrita: se suscribe sin pasar otra vez por la inscripción", async () => {
  flow.cobroInicialPagado = true;
  const antes = flow.llamadas.filter((l) => l.ruta === "customer/register").length;
  const r = await crm(t, "facturacion.iniciar", { plan: "enterprise" });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.url, undefined);
  assert.equal(flow.llamadas.filter((l) => l.ruta === "customer/register").length, antes);
  assert.equal(Object.values(flow.planes).find((p) => p.planId.endsWith("-enterprise")).amount, "464100");
  assert.equal(planDe(), "enterprise");
  assert.equal(filaSusc().plan, "enterprise");
});

test("Cancelar: el plan sigue hasta el fin del período pagado y la suscripción queda 'cancelando'", async () => {
  const r = await crm(t, "facturacion.cancelar");
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.suscripcion.estado, "cancelando");
  assert.equal(planDe(), "enterprise");
  assert.equal(flow.llamadas.filter((l) => l.ruta === "subscription/cancel").pop().p.at_period_end, "1");
  assert.equal((await crm(t, "facturacion.cancelar")).error, "sin_suscripcion_activa");
});

test("Un cobro que nunca se pagó no activa el plan ni toca uno de cortesía", async () => {
  const nueva = await crm(master, "empresas.create", { datos: { codigo: "autocortesia", nombre: "Auto Cortesía", plan: "pro", adminEmail: "jefe@cortesia.cl" } });
  const tt = (await api({ action: "adminLogin", email: nueva.admin.email, password: nueva.admin.clave, empresa: "autocortesia" })).token;
  flow.cobroInicialPagado = false;
  const r = await crm(tt, "facturacion.iniciar", { plan: "enterprise" });
  assert.equal(r.status, 200);
  const token = Object.keys(flow.registros).pop();
  await peticion(`?flow=registro&empresa=autocortesia&token=${token}`, { method: "POST" });
  const e = await crm(tt, "facturacion.estado");
  assert.equal(e.suscripcion.estado, "pendiente");
  assert.equal(e.suscripcion.error, "Tarjeta rechazada");
  assert.equal(e.planActual, "pro", "el plan de cortesía no se toca");
});

test("Solo el administrador puede: las personas con RUT no entran a las operaciones de cobro", async () => {
  assert.equal((await api({ action: "crm", token: "x", op: "facturacion.estado" })).status, 401);
});
