// Fase 5: superadministrador, alta de automotoras, administrador propio de cada una y aislamiento de sus integraciones.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, api, nuevaIp, loginAdmin, crm, db, correos } from "./helpers/api-env.mjs";

let admin, alta, sur;

before(async () => {
  await iniciarFuncion();
  admin = await loginAdmin();
});

const datos = { codigo: "autosur", nombre: "Auto Sur", plan: "pro", adminEmail: "jefe@autosur.cl" };
const entrarAdmin = (email, password, empresa) => { nuevaIp(); return api({ action: "adminLogin", email, password, empresa }); };

test("Solo la cuenta maestra administra empresas", async () => {
  assert.equal((await crm(admin, "empresas.get")).super, true);
  const lista = await crm(admin, "empresas.list");
  assert.equal(lista.status, 200, JSON.stringify(lista));
  assert.ok(lista.empresas.some((e) => e.codigo === "drivefuturo" && e.base));
});

test("Alta: valida los datos y no repite el código", async () => {
  for (const [mal, error] of [[{ codigo: "A B" }, "codigo_invalido"], [{ nombre: "x" }, "nombre_invalido"], [{ plan: "oro" }, "plan_invalido"], [{ adminEmail: "no" }, "correo_invalido"], [{ estado: "suspendida" }, "estado_invalido"]]) {
    assert.equal((await crm(admin, "empresas.create", { datos: { ...datos, ...mal } })).error, error, JSON.stringify(mal));
  }
  assert.equal((await crm(admin, "empresas.create", { datos: { ...datos, codigo: "drivefuturo" } })).error, "codigo_en_uso");
});

test("Alta: crea empresa, local y administrador; la clave se entrega una sola vez y no queda en claro", async () => {
  alta = await crm(admin, "empresas.create", { datos });
  assert.equal(alta.status, 200, JSON.stringify(alta));
  assert.match(alta.admin.clave, /^[A-Za-z0-9]{8,}$/);
  assert.match(alta.admin.recuperacion, /^[A-Z0-9]{4}-/);
  const id = alta.empresa.id;
  assert.equal(db.tablas.locales.filter((l) => l.empresa_id === id).length, 1);
  const registro = db.tablas.kv_store.find((f) => f.key === "admin_auth" && f.empresa_id === id);
  assert.ok(registro && !registro.value.includes(alta.admin.clave));
});

test("El administrador nuevo entra con su código y solo ve lo suyo; la clave maestra no abre otra empresa", async () => {
  const sinCodigo = await entrarAdmin(alta.admin.email, alta.admin.clave);
  assert.equal(sinCodigo.status, 401, "sin código se busca en la primera empresa");
  const r = await entrarAdmin(alta.admin.email, alta.admin.clave, "AutoSur");
  assert.equal(r.status, 200, JSON.stringify(r));
  sur = r.token;
  assert.equal((await entrarAdmin("admin@prueba.cl", "cualquiera", "autosur")).status, 401);
  const locales = await crm(sur, "locales.list");
  assert.deepEqual(locales.locales.map((l) => l.nombre), ["Casa matriz"]);
  const u = await crm(sur, "usuarios.create", { datos: { nombre: "Vendedor Sur", rut: "12.345.678-5", roles: ["ejecutivo"], localId: locales.locales[0].id } });
  assert.equal(u.status, 200, JSON.stringify(u));
  assert.ok(!(await crm(admin, "usuarios.list")).usuarios.some((x) => x.nombre === "Vendedor Sur"));
});

test("Un administrador de otra empresa no administra empresas ni ve el estado de la plataforma", async () => {
  assert.equal((await crm(sur, "empresas.get")).super, false);
  for (const op of ["empresas.list", "empresas.create", "sistema.estado", "archivos.estado"]) assert.equal((await crm(sur, op, { datos })).status, 403, op);
});

test("Las integraciones de la plataforma no se usan en otra empresa, aunque su plan las incluya", async () => {
  const cat = await api({ action: "ventas", token: sur, op: "catalogos" });
  assert.deepEqual(cat.modulos, ["whatsapp", "marketing"]); // WhatsApp se conecta por empresa; Ads e IA todavía no
  assert.equal((await api({ action: "ventas", token: sur, op: "wa.estado" })).configurado, false, "no hereda las credenciales de la primera empresa");
  const antes = correos.length;
  const locales = await crm(sur, "locales.list");
  const v = await api({ action: "ventas", token: sur, op: "leads.save", localId: locales.locales[0].id, datos: { nombre: "Cliente Sur", telefono: "+56912345678", tipo: "venta", fuente: "Sitio web" } });
  assert.ok(v.status < 500, JSON.stringify(v));
  await new Promise((r) => setTimeout(r, 50));
  for (const c of correos.slice(antes)) assert.match(c.from, /vía Drive Futuro|Sur/, "el remitente lleva el nombre de la empresa, nunca el de la primera");
  for (const c of correos.slice(antes)) assert.doesNotMatch(c.from, /^Drive Futuro </);
});

test("Plan y suspensión: se cambian desde el superadministrador y la suspendida pierde el acceso al instante", async () => {
  assert.equal((await crm(admin, "empresas.update", { id: "df000000-0000-4000-8000-000000000001", cambios: { estado: "suspendida" } })).error, "empresa_base");
  const up = await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { plan: "gratuito", estado: "suspendida" } });
  assert.equal(up.status, 200, JSON.stringify(up));
  assert.equal((await crm(sur, "locales.list")).status, 401);
  assert.equal((await entrarAdmin(alta.admin.email, alta.admin.clave, "autosur")).status, 401);
  await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { estado: "activa" } });
  assert.equal((await crm(sur, "locales.list")).status, 200);
});

test("Nueva clave de administrador: la anterior deja de servir", async () => {
  const r = await crm(admin, "empresas.nueva_clave", { id: alta.empresa.id, email: "otro@autosur.cl" });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal((await entrarAdmin(alta.admin.email, alta.admin.clave, "autosur")).status, 401);
  assert.equal((await entrarAdmin("otro@autosur.cl", r.admin.clave, "autosur")).status, 200);
});
