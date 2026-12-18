// Sitio público por empresa («/a/<código>») y permisos por rol separados entre empresas.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, api, nuevaIp, loginAdmin, crm, db, correos } from "./helpers/api-env.mjs";
import { codigoSitio } from "../src/sitio-ruta.js";

let admin, otro, alta;
const DF = "df000000-0000-4000-8000-000000000001";
const publico = (extra) => { nuevaIp(); return api({ action: "public", ...extra }); };

before(async () => {
  await iniciarFuncion();
  admin = await loginAdmin();
  alta = await crm(admin, "empresas.create", { datos: { codigo: "autosol", nombre: "Auto Sol", plan: "pro", adminEmail: "jefa@autosol.cl" } });
  assert.equal(alta.status, 200, JSON.stringify(alta));
  nuevaIp();
  otro = (await api({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: "autosol" })).token;
});

test("La dirección «/a/<código>» identifica a la automotora", () => {
  assert.equal(codigoSitio("/a/AutoSol"), "autosol");
  assert.equal(codigoSitio("/a/autosol/vehiculo/123"), "autosol");
  for (const r of ["/", "/vender", "/a/", "/a/x", "/autos/a/autosol"]) assert.equal(codigoSitio(r), "", r);
});

test("Cada sitio muestra su catálogo y su nombre, nunca los de otra", async () => {
  const df = await publico({ op: "catalogo" });
  const sol = await publico({ op: "catalogo", empresa: "autosol" });
  assert.equal(df.empresa.nombre, "Drive Futuro");
  assert.equal(sol.empresa.nombre, "Auto Sol");
  assert.equal(sol.empresa.autocompleta, false);
  assert.deepEqual(sol.vehiculos, []);
  assert.equal((await publico({ op: "catalogo", empresa: "no-existe" })).status, 404);
  assert.equal((await publico({ op: "patente", empresa: "autosol", patente: "ABCD12" })).status, 404);
});

test("Una solicitud del sitio crea el lead en esa automotora y los correos salen con su nombre", async () => {
  const antes = correos.length;
  const id = alta.empresa.id;
  const local = db.tablas.locales.find((l) => l.empresa_id === id).id;
  const veh = { id: "5a000000-0000-4000-8000-0000000000aa", empresa_id: id, local_id: local, marca: "Kia", modelo: "Rio", anio: 2022, km: 1000, estado: "disponible", activo: true, precio_lista: 9000000, fotos: [] };
  (db.tablas.vehiculos ||= []).push(veh);
  assert.equal((await publico({ op: "catalogo", empresa: "autosol" })).vehiculos.length, 1);
  assert.ok(!(await publico({ op: "catalogo" })).vehiculos.some((v) => v.id === veh.id));
  assert.equal((await publico({ op: "vehiculo", id: veh.id })).status, 404, "el sitio de la primera empresa no lo muestra");
  const r = await publico({ op: "solicitud", empresa: "autosol", vehiculoId: veh.id, tipo: "consulta", nombre: "Visitante Sol", codigoPais: "56", telefono: "912345678", email: "v@sol.cl", mensaje: "Hola", acepta: true, abiertoEn: Date.now() - 20_000, web: "" });
  assert.equal(r.status, 200, JSON.stringify(r));
  await new Promise((res) => setTimeout(res, 30));
  assert.equal(db.tablas.leads.filter((l) => l.empresa_id === id).length, 1);
  assert.equal(db.tablas.leads.filter((l) => l.empresa_id !== id && l.empresa_id && l.empresa_id !== DF).length, 0);
  assert.ok(!db.tablas.clientes.some((c) => c.nombre === "Visitante Sol" && c.empresa_id !== id));
  for (const c of correos.slice(antes)) assert.match(c.from, /^Auto Sol vía Drive Futuro <avisos@prueba\.cl>$/, c.from);
});

test("Empresa suspendida: su sitio deja de existir", async () => {
  await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { estado: "suspendida" } });
  assert.equal((await publico({ op: "catalogo", empresa: "autosol" })).status, 404);
  await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { estado: "activa" } });
});

test("Los permisos por rol de una empresa no se aplican en otra (memoria temporal separada)", async () => {
  assert.equal((await crm(otro, "permisos.setRol", { rol: "ejecutivo", permisos: ["leads.propios"] })).status, 200);
  const sol = (await crm(otro, "permisos.get")).porRol.ejecutivo;
  const df = (await crm(admin, "permisos.get")).porRol.ejecutivo;
  assert.deepEqual(sol, ["leads.propios"]);
  assert.ok(df.length > 1);
});

test("La marca entrega el código solo a las demás empresas", async () => {
  assert.equal((await api({ action: "marca", token: otro })).codigo, "autosol");
  assert.equal((await api({ action: "marca", token: admin })).codigo, "");
});
