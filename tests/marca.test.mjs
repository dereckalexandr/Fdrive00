// Marca por empresa: nombre y logo propios en pantallas, PDF y contratos; ninguna otra automotora hereda «Drive Futuro».
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, api, nuevaIp, loginAdmin, crm } from "./helpers/api-env.mjs";
import { validarLogo, MAX_LOGO } from "../supabase/functions/api/marca-core.js";
import { contratoConsignacion } from "../supabase/functions/api/contrato-consignacion-core.js";
import { buildNotaVentaPdf } from "../src/pdf-report.js";
import { setMarca } from "../src/marca.js";

const JPG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
let admin, otro;

before(async () => {
  await iniciarFuncion();
  admin = await loginAdmin();
  const alta = await crm(admin, "empresas.create", { datos: { codigo: "autonorte", nombre: "Auto Norte", plan: "pro", adminEmail: "jefa@autonorte.cl" } });
  assert.equal(alta.status, 200, JSON.stringify(alta));
  nuevaIp();
  otro = (await api({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: "autonorte" })).token;
});

test("Cada empresa recibe su nombre y su logo; sin sesión no se entrega nada", async () => {
  assert.equal((await api({ action: "marca", token: admin })).nombre, "Drive Futuro");
  assert.equal((await api({ action: "marca", token: otro })).nombre, "Auto Norte");
  assert.equal((await crm(otro, "config.get")).config.sitio_nombre, "Auto Norte");
  assert.equal((await crm(otro, "marca.logo_guardar", { logo: JPG })).status, 200);
  assert.equal((await api({ action: "marca", token: otro })).logo, JPG);
  assert.equal((await api({ action: "marca", token: admin })).logo, "");
  assert.equal((await api({ action: "marca" })).status, 401);
});

test("Logo: solo un JPEG pequeño en data URL", () => {
  assert.equal(validarLogo("").ok, true);
  assert.equal(validarLogo(JPG).ok, true);
  for (const mal of ["data:image/png;base64,iVBOR", "https://x/logo.jpg", "data:image/jpeg;base64,/9j/\"><script>", JPG + "A".repeat(MAX_LOGO), 5]) assert.equal(validarLogo(mal).ok, false);
});

test("Contrato de consignación: nombra a la automotora y su RUT, nunca a otra", () => {
  const base = { fecha: "2026-12-16", plazo_dias: 30, local: { nombre: "Centro" } };
  const { partes } = contratoConsignacion({ ...base, empresa: { nombre: "Auto Norte SpA", rut: "76.111.111-6" } }, String);
  assert.match(partes, /AUTO NORTE SPA, RUT 76\.111\.111-6, local «Centro»/);
  assert.doesNotMatch(contratoConsignacion(base, String).partes, /DRIVE FUTURO/);
});

test("PDF: lleva el nombre de la automotora conectada", () => {
  setMarca({ nombre: "Auto Norte" });
  const pdf = Buffer.from(buildNotaVentaPdf({ folio: "NV-1", vehiculo: {}, cliente: {}, pagos: [] }, { fmt: String })).toString("latin1");
  setMarca(null);
  assert.match(pdf, /AUTO NORTE/);
  assert.doesNotMatch(pdf, /DRIVE FUTURO|Drive Futuro/);
});
