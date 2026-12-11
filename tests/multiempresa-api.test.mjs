// Fase 2 multiempresa contra la función real: ingreso con código de empresa y aislamiento de datos entre automotoras.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, api, nuevaIp, loginAdmin, crm, db } from "./helpers/api-env.mjs";

const DF = "df000000-0000-4000-8000-000000000001";
const SUR = "5a000000-0000-4000-8000-000000000002";
const CLAVE = "Prueba12345";
let admin;

before(async () => {
  await iniciarFuncion();
  admin = await loginAdmin();
  // Drive Futuro: una persona con permiso de tasaciones (puede usar sus propias claves de kv).
  const loc = await crm(admin, "locales.create", { nombre: "Casa matriz" });
  const u = await crm(admin, "usuarios.create", { datos: { nombre: "Ana DF", rut: "12.345.678-5", roles: ["tasador"], localId: loc.local.id }, clave: CLAVE });
  assert.equal(u.status, 200, JSON.stringify(u));
  // Auto Sur: otra empresa con una persona que tiene el MISMO RUT y su propia clave (se copia la fila y se cambia de empresa).
  db.tablas.empresas.push({ id: SUR, codigo: "autosur", nombre: "Auto Sur", plan: "pro", estado: "activa" });
  db.tablas.empresas.push({ id: "5b000000-0000-4000-8000-000000000003", codigo: "pausada", nombre: "Pausada", plan: "pro", estado: "suspendida" });
  const ana = db.tablas.usuarios.find((x) => x.rut === "12345678-5");
  db.tablas.usuarios.push({ ...ana, id: "u-sur-1", empresa_id: SUR, nombre: "Ana Sur", local_id: null });
});

const entrar = (extra = {}) => { nuevaIp(); return api({ action: "userLogin", rut: "12.345.678-5", password: CLAVE, ...extra }); };

test("Ingreso: sin código rige la primera automotora; con código entra a la suya", async () => {
  const sinCodigo = await entrar();
  assert.equal(sinCodigo.status, 200, JSON.stringify(sinCodigo));
  assert.equal(sinCodigo.me.nombre, "Ana DF");
  const df = await entrar({ empresa: "DriveFuturo" });
  assert.equal(df.me.nombre, "Ana DF", "el código no distingue mayúsculas");
  const sur = await entrar({ empresa: "autosur" });
  assert.equal(sur.status, 200, JSON.stringify(sur));
  assert.equal(sur.me.nombre, "Ana Sur", "el mismo RUT en otra empresa es otra persona");
});

test("Ingreso: código inexistente, mal formado o de empresa suspendida responden como una clave mala", async () => {
  for (const empresa of ["noexiste", "pausada", "../x", "a", "x".repeat(60)]) {
    const r = await entrar({ empresa });
    assert.equal(r.status, 401, empresa);
    assert.equal(r.error, "invalid_credentials", empresa);
  }
});

test("Cada sesión trabaja solo con los datos de su empresa (mismas claves, valores distintos)", async () => {
  const df = await entrar();
  const sur = await entrar({ empresa: "autosur" });
  const claveDf = `tasacion::${df.me.id}::t1`;
  const claveSur = `tasacion::${sur.me.id}::t1`;
  assert.equal((await api({ action: "kv", token: df.token, op: "set", key: claveDf, value: "de-df" })).status, 200);
  assert.equal((await api({ action: "kv", token: sur.token, op: "set", key: claveSur, value: "de-sur" })).status, 200);
  // Cada fila quedó en su empresa.
  assert.equal(db.tablas.kv_store.find((f) => f.key === claveDf).empresa_id, DF);
  assert.equal(db.tablas.kv_store.find((f) => f.key === claveSur).empresa_id, SUR);
  // Una sesión no ve la clave de la otra aunque conozca su nombre exacto (ni siquiera con permiso de prefijo propio).
  const cruzada = await api({ action: "kv", token: sur.token, op: "get", key: claveDf });
  assert.ok(cruzada.status === 403 || cruzada.value === null, JSON.stringify(cruzada));
  // Las listas tampoco se mezclan.
  const lista = await api({ action: "kv", token: sur.token, op: "list", prefix: "tasacion::" });
  assert.ok(!(lista.keys || []).includes(claveDf));
});

test("Dos empresas pueden usar la MISMA clave de kv sin pisarse", async () => {
  // La cuenta maestra es de la primera empresa; Auto Sur escribe directo la misma clave desde su sesión de persona.
  const df = await entrar();
  const sur = await entrar({ empresa: "autosur" });
  // La clave propia lleva el id de la persona; para repetir la clave exacta se usa la prueba de aislamiento a nivel de base:
  await api({ action: "kv", token: df.token, op: "set", key: `tasacion::${df.me.id}::mismo`, value: "uno" });
  db.tablas.kv_store.push({ key: `tasacion::${df.me.id}::mismo`, value: "otro", empresa_id: SUR });
  const v = await api({ action: "kv", token: df.token, op: "get", key: `tasacion::${df.me.id}::mismo` });
  assert.equal(v.value, "uno", "Drive Futuro lee el suyo, no el de Auto Sur con la misma clave");
  await api({ action: "kv", token: df.token, op: "delete", key: `tasacion::${df.me.id}::mismo` });
  assert.ok(db.tablas.kv_store.some((f) => f.value === "otro" && f.empresa_id === SUR), "borrar en una empresa no toca la otra");
  assert.ok(sur.token);
});

test("La cuenta maestra y la lista de usuarios solo ven la empresa de la sesión", async () => {
  const lista = await crm(admin, "usuarios.list");
  const nombres = (lista.usuarios || []).map((u) => u.nombre);
  assert.ok(nombres.includes("Ana DF"));
  assert.ok(!nombres.includes("Ana Sur"), "los usuarios de Auto Sur no aparecen en Drive Futuro");
});

test("Lo que se crea en una sesión queda con la empresa de esa sesión", async () => {
  const antes = db.tablas.bitacora.length;
  await crm(admin, "locales.create", { nombre: "Sucursal norte" });
  const nuevas = db.tablas.bitacora.slice(antes);
  assert.ok(nuevas.length > 0);
  assert.ok(nuevas.every((f) => (f.empresa_id ?? DF) === DF));
  assert.equal(db.tablas.locales.find((l) => l.nombre === "Sucursal norte").empresa_id, DF);
});

// Guarda estructural: nada habla con la base sin pasar por el punto único (el cliente acotado de index.ts).
import { readdirSync, readFileSync } from "node:fs";
const DIR = new URL("../supabase/functions/api/", import.meta.url);
const fuentes = readdirSync(DIR).filter((f) => /\.(ts|js)$/.test(f));

test("Guarda: solo index.ts crea el cliente de la base y el cliente sin acotar solo arma los acotados", () => {
  for (const f of fuentes) {
    const t = readFileSync(new URL(f, DIR), "utf8");
    if (f !== "index.ts") {
      assert.ok(!/createClient\s*\(/.test(t), `${f} crea su propio cliente de base`);
      assert.ok(!/\bsbBase\b/.test(t) && !/\bsb\.base\b/.test(t), `${f} usa el cliente sin acotar`);
    }
  }
  const idx = readFileSync(new URL("index.ts", DIR), "utf8");
  const usos = [...idx.matchAll(/sbBase\.from\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(usos, ["empresas"], "el cliente sin acotar solo lee la tabla global de empresas");
  assert.equal((idx.match(/createClient\(/g) || []).length, 1);
});

test("Guarda: toda tabla de datos nombrada en el servidor lleva empresa_id (o es global)", () => {
  const sql = readdirSync(new URL("../", import.meta.url)).filter((f) => /^supabase.*\.sql$/.test(f)).map((f) => readFileSync(new URL("../" + f, import.meta.url), "utf8")).join("\n");
  const migracion = readFileSync(new URL("../supabase-crm-empresas.sql", import.meta.url), "utf8");
  const conEmpresa = new Set([...(/tablas text\[\] := array\[([\s\S]*?)\];/.exec(migracion) || [])[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
  const globales = new Set(["empresas", "patentes_consultadas"]);
  const usadas = new Set();
  for (const f of fuentes) for (const m of readFileSync(new URL(f, DIR), "utf8").matchAll(/\.from\(\s*"([a-z_]+)"\s*\)/g)) usadas.add(m[1]);
  for (const t of usadas) {
    if (["kv_store", "archivos"].includes(t) || globales.has(t)) continue;
    const propia = new RegExp(`create table (if not exists )?${t}\\b[\\s\\S]*?empresa_id`, "i").test(sql);
    assert.ok(conEmpresa.has(t) || propia, `${t} se consulta pero no tiene empresa_id`);
  }
});
