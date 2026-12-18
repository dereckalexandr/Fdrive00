// Código de automotora para ingresar: 6 dígitos aleatorios, obligatorio para todas (incluida Drive Futuro).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, api, apiCrudo, nuevaIp, loginAdmin, crm, db, ADMIN_EMAIL, ADMIN_PW, CODIGO_INGRESO_DF } from "./helpers/api-env.mjs";
import { generarCodigoIngreso, CODIGO_INGRESO } from "../supabase/functions/api/empresas-core.js";

let master, alta;
const crudo = (b) => { nuevaIp(); return apiCrudo(b); };
before(async () => { await iniciarFuncion(); master = await loginAdmin(); });

test("Generador: 6 dígitos, sin cero inicial, distintos entre sí", () => {
  const s = new Set();
  for (let i = 0; i < 2000; i++) { const c = generarCodigoIngreso(); assert.match(c, CODIGO_INGRESO); assert.equal(c.length, 6); s.add(c); }
  assert.ok(s.size > 1900, "reparto amplio");
  assert.equal(CODIGO_INGRESO.test("012345"), false);
  assert.equal(CODIGO_INGRESO.test("12345"), false);
  assert.equal(CODIGO_INGRESO.test("1234567"), false);
});

test("El código es obligatorio: sin código, con el nombre de texto o con basura no se entra (administrador y personas)", async () => {
  for (const empresa of [undefined, "", "drivefuturo", "DriveFuturo", "48291", "4829130", "abcdef", "482913 x", "../1"]) {
    const a = await crudo({ action: "adminLogin", email: ADMIN_EMAIL, password: ADMIN_PW, ...(empresa === undefined ? {} : { empresa }) });
    assert.equal(a.status, 401, `admin ${empresa}`);
    const u = await crudo({ action: "userLogin", rut: "12.345.678-5", password: "Prueba12345", ...(empresa === undefined ? {} : { empresa }) });
    assert.equal(u.status, 401, `usuario ${empresa}`);
  }
  assert.equal((await crudo({ action: "adminStatus" })).hasExtra, false);
});

test("Con el código de 6 dígitos de Drive Futuro entra el administrador (con o sin espacios, también como número)", async () => {
  assert.match(CODIGO_INGRESO_DF, CODIGO_INGRESO);
  assert.ok((await crudo({ action: "adminLogin", email: ADMIN_EMAIL, password: ADMIN_PW, empresa: CODIGO_INGRESO_DF })).token);
  assert.ok((await crudo({ action: "adminLogin", email: ADMIN_EMAIL, password: ADMIN_PW, empresa: ` ${CODIGO_INGRESO_DF} ` })).token);
  assert.ok((await crudo({ action: "adminLogin", email: ADMIN_EMAIL, password: ADMIN_PW, empresa: Number(CODIGO_INGRESO_DF) })).token);
  // Un código de otra automotora con la clave maestra no abre nada.
  assert.equal((await crudo({ action: "adminLogin", email: ADMIN_EMAIL, password: ADMIN_PW, empresa: "999999" })).status, 401);
});

test("Alta de una automotora: recibe un código aleatorio único, se muestra en la lista y sirve para ingresar", async () => {
  alta = await crm(master, "empresas.create", { datos: { codigo: "autocod", nombre: "Auto Cod", plan: "pro", adminEmail: "jefe@autocod.cl" } });
  assert.equal(alta.status, 200, JSON.stringify(alta));
  assert.match(alta.codigo_ingreso, CODIGO_INGRESO);
  assert.notEqual(alta.codigo_ingreso, CODIGO_INGRESO_DF);
  const lista = await crm(master, "empresas.list");
  assert.equal(lista.empresas.find((e) => e.codigo === "autocod").codigo_ingreso, alta.codigo_ingreso);
  assert.equal(lista.empresas.find((e) => e.base).codigo_ingreso, CODIGO_INGRESO_DF);
  const entrar = (empresa) => crudo({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa });
  assert.ok((await entrar(alta.codigo_ingreso)).token);
  assert.equal((await entrar("autocod")).status, 401, "el nombre de texto ya no sirve para ingresar");
  assert.equal((await entrar(CODIGO_INGRESO_DF)).status, 401, "ni el código de otra automotora");
});

test("Los códigos de ingreso no se repiten entre automotoras", async () => {
  const otra = await crm(master, "empresas.create", { datos: { codigo: "autodos", nombre: "Auto Dos", plan: "pro", adminEmail: "jefe@autodos.cl" } });
  const codigos = db.tablas.empresas.map((e) => e.codigo_ingreso).filter(Boolean);
  assert.equal(new Set(codigos).size, codigos.length);
  assert.notEqual(otra.codigo_ingreso, alta.codigo_ingreso);
});

test("Código nuevo: solo la cuenta maestra; el anterior deja de servir y el nuevo sirve", async () => {
  const id = alta.empresa.id;
  const viejo = alta.codigo_ingreso;
  const t = (await crudo({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: viejo })).token;
  assert.equal((await crm(t, "empresas.nuevo_codigo", { id })).status, 403, "el administrador de una automotora no puede");
  const r = await crm(master, "empresas.nuevo_codigo", { id });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.match(r.codigo_ingreso, CODIGO_INGRESO);
  assert.notEqual(r.codigo_ingreso, viejo);
  const entrar = (c) => crudo({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: c });
  assert.equal((await entrar(viejo)).status, 401);
  assert.ok((await entrar(r.codigo_ingreso)).token);
  assert.equal((await crm(master, "empresas.nuevo_codigo", { id: "00000000-0000-4000-8000-000000000000" })).status, 404);
});

test("Empresa suspendida: su código deja de servir", async () => {
  const id = alta.empresa.id;
  const cod = db.tablas.empresas.find((e) => e.id === id).codigo_ingreso;
  await crm(master, "empresas.update", { id, cambios: { estado: "suspendida" } });
  assert.equal((await crudo({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: cod })).status, 401);
});

test("El sitio público y los webhooks siguen con el código de texto, no con el de ingreso", async () => {
  nuevaIp();
  const r = await api({ action: "public", op: "catalogo", empresa: "drivefuturo" });
  assert.equal(r.status, 200);
  nuevaIp();
  assert.equal((await api({ action: "public", op: "catalogo", empresa: CODIGO_INGRESO_DF })).status, 404, "el código de ingreso no abre el sitio público");
});
