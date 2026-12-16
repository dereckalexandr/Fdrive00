// Fase 3: planes y límites. Reglas puras y luego contra la función real con una automotora Gratuita y una Pro.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { iniciarFuncion, api, nuevaIp, loginAdmin, crm, db } from "./helpers/api-env.mjs";
import { PLANES, planPorNombre, moduloDeOp, mensajeLimite, sinCupo, sinEspacio, olvidarPlanes } from "../supabase/functions/api/planes-core.js";

const MB = 1024 * 1024;
const GRATIS = "6a000000-0000-4000-8000-000000000006";
const CLAVE = "Prueba12345";
let admin, gratis;

before(async () => {
  await iniciarFuncion();
  admin = await loginAdmin();
  const loc = await crm(admin, "locales.create", { nombre: "Casa matriz" });
  const u = await crm(admin, "usuarios.create", { datos: { nombre: "Jefa", rut: "12.345.678-5", roles: ["jefe_local"], localId: loc.local.id }, clave: CLAVE });
  assert.equal(u.status, 200, JSON.stringify(u));
  // Automotora Gratuita: la misma persona copiada a su empresa, con su local.
  db.tablas.empresas.push({ id: GRATIS, codigo: "chica", nombre: "Chica", plan: "gratuito", estado: "activa" });
  db.tablas.locales.push({ id: "loc-chica", nombre: "Chica", activo: true, empresa_id: GRATIS });
  const jefa = db.tablas.usuarios.find((x) => x.rut === "12345678-5");
  db.tablas.usuarios.push({ ...jefa, id: "u-chica", empresa_id: GRATIS, local_id: "loc-chica" });
  nuevaIp();
  const l = await api({ action: "userLogin", rut: "12.345.678-5", password: CLAVE, empresa: "chica" });
  assert.equal(l.status, 200, JSON.stringify(l));
  gratis = l.token;
});

const ventas = (token, op, extra = {}) => api({ action: "ventas", token, op, ...extra });

test("Límites aprobados", () => {
  assert.deepEqual([PLANES.gratuito.locales, PLANES.gratuito.usuarios, PLANES.gratuito.vehiculos, PLANES.gratuito.bytes], [1, 3, 30, 100 * MB]);
  assert.deepEqual([PLANES.pro.locales, PLANES.pro.usuarios, PLANES.pro.vehiculos, PLANES.pro.bytes], [3, 15, 200, 500 * MB]);
  for (const r of ["locales", "usuarios", "vehiculos", "bytes"]) assert.equal(PLANES.enterprise[r], null, r);
  assert.deepEqual(PLANES.gratuito.modulos, []);
  assert.ok(PLANES.pro.modulos.includes("whatsapp") && PLANES.pro.modulos.includes("marketing"));
  assert.ok(!PLANES.pro.modulos.includes("ads") && !PLANES.pro.modulos.includes("ia"));
  assert.equal(planPorNombre("inventado"), PLANES.gratuito, "un plan desconocido no abre nada");
  assert.equal(moduloDeOp("wa.list"), "whatsapp");
  assert.equal(moduloDeOp("marketing.ads.estado"), "ads");
  assert.equal(moduloDeOp("marketing.resumen"), "marketing");
  assert.equal(moduloDeOp("leads.list"), null);
  assert.match(mensajeLimite("gratuito", "locales"), /hasta 1 local\./);
  assert.match(mensajeLimite("pro", "bytes"), /500 MB/);
});

// Cliente mínimo para probar los cupos sin la función completa.
const falso = (empresaId, plan, { count = 0, bytes = 0, errorRpc = false } = {}) => ({
  empresaId,
  from: (t) => (t === "empresas"
    ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { plan }, error: null }) }) }) }
    : { select: () => ({ eq: async () => ({ count, error: null }) }) }),
  rpc: async () => (errorRpc ? { data: null, error: { message: "no existe la función" } } : { data: bytes, error: null }),
});

test("Cupos: en el borde se bloquea, Enterprise nunca, y sin la función SQL el almacenamiento no bloquea", async () => {
  olvidarPlanes();
  assert.equal(await sinCupo(falso("a", "gratuito", { count: 29 }), "vehiculos"), null);
  assert.ok(await sinCupo(falso("a", "gratuito", { count: 30 }), "vehiculos"));
  assert.equal(await sinCupo(falso("b", "enterprise", { count: 100000 }), "vehiculos"), null);
  assert.equal(await sinEspacio(falso("c", "gratuito", { bytes: 100 * MB - 10 }), "e1", 10), null);
  assert.ok(await sinEspacio(falso("c", "gratuito", { bytes: 100 * MB - 10 }), "e1", 11));
  assert.equal(await sinEspacio(falso("c", "gratuito", { errorRpc: true }), "e1", 999 * MB), null);
  olvidarPlanes();
});

test("Gratuita: sin WhatsApp, Marketing ni Ads; Drive Futuro (Enterprise) los tiene", async () => {
  for (const op of ["wa.list", "wa.resumen", "marketing.resumen", "marketing.ads.estado"]) {
    const r = await ventas(gratis, op);
    assert.equal(r.status, 403, op);
    assert.equal(r.error, "plan_sin_modulo", op);
    assert.match(r.detalle, /plan Gratuito no incluye/);
  }
  const cat = await ventas(gratis, "catalogos");
  assert.deepEqual(cat.modulos, []);
  const catDf = await ventas(admin, "catalogos");
  assert.ok(catDf.modulos.includes("whatsapp") && catDf.modulos.includes("ads"));
  assert.notEqual((await ventas(admin, "wa.resumen")).error, "plan_sin_modulo");
});

test("Gratuita: el vehículo número 31 no entra al inventario; los dados de baja no cuentan", async () => {
  for (let i = 0; i < 30; i++) db.tablas.vehiculos.push({ id: `v-${i}`, patente: `AA${i}`, activo: true, local_id: "loc-chica", empresa_id: GRATIS });
  const datos = { patente: "BBCL23", marca: "Toyota", modelo: "Yaris", anio: 2020, km: 1000, precio: 8000000 };
  const lleno = await ventas(gratis, "inventario.save", { datos });
  assert.equal(lleno.error, "limite_plan", JSON.stringify(lleno));
  assert.match(lleno.detalle, /hasta 30 vehículos/);
  db.tablas.vehiculos.find((v) => v.id === "v-0").activo = false;
  const cabe = await ventas(gratis, "inventario.save", { datos });
  assert.equal(cabe.status, 200, JSON.stringify(cabe));
});

test("Almacenamiento: al pasar el cupo la subida se rechaza y no queda guardada en ninguna parte", async () => {
  // Carpeta de la empresa Gratuita ya casi llena.
  db.objetos.set("archivos/e6a000000/relleno", { bytes: new Uint8Array(100 * MB - 5), type: "image/jpeg" });
  nuevaIp();
  const base = db.tablas.usuarios.find((x) => x.id === "u-chica");
  db.tablas.usuarios.push({ ...base, id: "u-fotos", rut: "11111111-1", roles: ["tasador"], permisos_extra: ["tasaciones.usar"] });
  const l = await api({ action: "userLogin", rut: "11.111.111-1", password: CLAVE, empresa: "chica" });
  const clave = `foto::u-fotos::f1`;
  const r = await api({ action: "kv", token: l.token, op: "set", key: clave, value: "data:image/jpeg;base64," + Buffer.alloc(64, 1).toString("base64") });
  assert.equal(r.error, "limite_plan", JSON.stringify(r));
  assert.ok(!db.tablas.kv_store.some((f) => f.key === clave));
});

test("La función SQL de medición solo la puede ejecutar el servidor", () => {
  const s = readFileSync(new URL("../supabase-crm-planes.sql", import.meta.url), "utf8");
  assert.match(s, /revoke all on function bytes_de_carpeta\(text\) from public, anon, authenticated/);
  assert.match(s, /grant execute on function bytes_de_carpeta\(text\) to service_role/);
  assert.match(s, /create or replace function/);
});
