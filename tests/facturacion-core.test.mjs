import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { montoConIva, preciosVisibles, planFlowId, firmarFlow, fechaFlow, evaluarSuscripcion, planVigente, DIAS_GRACIA } from "../supabase/functions/api/facturacion-core.js";

test("Precios: netos del plan de negocios y total con IVA 19%", () => {
  assert.equal(montoConIva("pro"), 153510);
  assert.equal(montoConIva("enterprise"), 464100);
  assert.deepEqual(preciosVisibles().pro, { neto: 129000, total: 153510, ivaPct: 19 });
});

test("Firma de Flow: igual a HMAC-SHA256 hex de nombre+valor ordenados, sin contar `s`", async () => {
  const p = { apiKey: "XXXX-XXXX-XXXX", currency: "CLP", amount: 5000 };
  const esperado = createHmac("sha256", "secreto").update("amount5000apiKeyXXXX-XXXX-XXXXcurrencyCLP").digest("hex");
  assert.equal(await firmarFlow(p, "secreto"), esperado);
  assert.equal(await firmarFlow({ ...p, s: "ya-firmado" }, "secreto"), esperado, "s no entra en la firma");
  assert.notEqual(await firmarFlow({ ...p, amount: 5001 }, "secreto"), esperado);
});

test("Identificador del plan en Flow: estable y sin guiones", () => {
  assert.equal(planFlowId("5b000000-0000-4000-8000-000000000003", "pro"), "pista-5b0000000000-pro");
});

test("Fechas de Flow: hora de Chile sin zona", () => {
  assert.equal(fechaFlow("2026-12-18 12:00:00").toISOString(), "2026-12-18T15:00:00.000Z");
  assert.equal(fechaFlow(null), null);
  assert.equal(fechaFlow("basura"), null);
});

const fac = (id, status, extra = {}) => ({ id, status, amount: 153510, period_start: "2026-12-01 00:00:00", period_end: "2027-01-01 00:00:00", ...extra });
test("Evaluar: sin pagos no hay plan; pagada = activa; impaga tras pagar = impaga; cancelación y baja", () => {
  assert.equal(evaluarSuscripcion(null).estado, "pendiente");
  assert.equal(evaluarSuscripcion({ status: 1, invoices: [] }).estado, "pendiente");
  const rech = evaluarSuscripcion({ status: 1, invoices: [fac(1, 0, { error: 1, errorDescription: "Tarjeta rechazada" })] });
  assert.equal(rech.estado, "pendiente");
  assert.equal(rech.error, "Tarjeta rechazada");
  const ok = evaluarSuscripcion({ status: 1, next_invoice_date: "2027-01-01 00:00:00", invoices: [fac(1, 1)] });
  assert.equal(ok.estado, "activa");
  assert.equal(ok.hasta.toISOString(), "2027-01-01T03:00:00.000Z");
  assert.equal(evaluarSuscripcion({ status: 1, invoices: [fac(1, 1), fac(2, 0, { period_start: "2027-01-01 00:00:00", period_end: "2027-02-01 00:00:00", error: 1 })] }).estado, "impaga");
  assert.equal(evaluarSuscripcion({ status: 1, cancel_at_period_end: 1, invoices: [fac(1, 1)] }).estado, "cancelando");
  assert.equal(evaluarSuscripcion({ status: 4, invoices: [fac(1, 1)] }).estado, "cancelada");
  assert.equal(evaluarSuscripcion({ status: 1, invoices: [fac(1, 2)] }).estado, "pendiente", "una factura anulada no cuenta como pago");
});

test("Plan vigente: período pagado, gracia tras un cobro rechazado, y gratuito al vencer", () => {
  const hasta = "2027-01-01T03:00:00.000Z";
  const antes = new Date("2026-12-20T00:00:00Z");
  const enGracia = new Date(new Date(hasta).getTime() + (DIAS_GRACIA - 1) * 86400000);
  const pasada = new Date(new Date(hasta).getTime() + (DIAS_GRACIA + 1) * 86400000);
  assert.equal(planVigente({ plan: "pro", estado: "activa", hasta }, antes), "pro");
  assert.equal(planVigente({ plan: "pro", estado: "impaga", hasta }, enGracia), "pro");
  assert.equal(planVigente({ plan: "pro", estado: "impaga", hasta }, pasada), "gratuito");
  assert.equal(planVigente({ plan: "pro", estado: "cancelando", hasta }, antes), "pro");
  assert.equal(planVigente({ plan: "pro", estado: "cancelando", hasta }, enGracia), "gratuito", "cancelado: sin gracia");
  assert.equal(planVigente({ plan: "pro", estado: "cancelada", hasta }, antes), "pro", "cancelada pero pagó hasta la fecha");
  assert.equal(planVigente({ plan: "pro", estado: "pendiente", hasta: null }, antes), null, "nunca pagó: no se toca el plan (puede ser de cortesía)");
  assert.equal(planVigente(null), null);
});
