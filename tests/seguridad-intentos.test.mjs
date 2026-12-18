// Límite de intentos fallidos de ingreso: por IP y por cuenta, guardado en la base (no solo en la memoria de la instancia).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { iniciarFuncion, api, nuevaIp, db, loginAdmin, ADMIN_EMAIL, ADMIN_PW } from "./helpers/api-env.mjs";

const DF = "df000000-0000-4000-8000-000000000001";
const SECRETO = "secreto-de-prueba-largo-largo-largo";
const clave = (k) => "intentos::" + createHash("sha256").update(`${SECRETO}|${k}`).digest().subarray(0, 16).toString("hex");
const ingresar = (email, password, extra = {}) => { nuevaIp(); return api({ action: "adminLogin", email, password, ...extra }); };

before(iniciarFuncion);

test("Administrador: repartir los intentos entre muchas IP no evita el bloqueo de la cuenta", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await ingresar("victima@x.cl", "mala" + i)).error, "invalid_credentials");
  assert.equal((await ingresar("victima@x.cl", "otra")).error, "too_many_attempts");
  // Otra cuenta y la maestra siguen entrando.
  assert.equal((await ingresar("otra@x.cl", "mala")).error, "invalid_credentials");
  assert.ok((await ingresar(ADMIN_EMAIL, ADMIN_PW)).token);
});

test("Los intentos quedan en la base, sin la IP ni el correo a la vista", () => {
  const filas = (db.tablas.kv_store || []).filter((f) => f.key.startsWith("intentos::"));
  assert.ok(filas.length >= 2);
  const todo = JSON.stringify(filas);
  assert.ok(!todo.includes("victima") && !/\b\d+\.\d+\.\d+\.\d+\b/.test(todo));
});

test("Un bloqueo guardado en la base se respeta aunque la instancia sea nueva", async () => {
  (db.tablas.kv_store ||= []).push({ empresa_id: DF, key: clave(`adminmail:${DF}|guardado@x.cl`), value: JSON.stringify({ n: 10, reset: Date.now() + 600_000 }), shared: false });
  assert.equal((await ingresar("guardado@x.cl", "lo-que-sea")).error, "too_many_attempts");
  // Un bloqueo vencido no cuenta.
  db.tablas.kv_store.push({ empresa_id: DF, key: clave(`adminmail:${DF}|vencido@x.cl`), value: JSON.stringify({ n: 10, reset: Date.now() - 1000 }), shared: false });
  assert.equal((await ingresar("vencido@x.cl", "lo-que-sea")).error, "invalid_credentials");
});

test("Personal: 10 claves malas para un RUT, desde IP distintas, bloquean ese RUT en esa empresa", async () => {
  const rut = "12.345.678-5";
  for (let i = 0; i < 10; i++) { nuevaIp(); assert.equal((await api({ action: "userLogin", rut, password: "mala" + i })).error, "invalid_credentials"); }
  nuevaIp();
  assert.equal((await api({ action: "userLogin", rut, password: "otra" })).error, "too_many_attempts");
  nuevaIp();
  assert.equal((await api({ action: "userLogin", rut: "6.000.000-K", password: "otra" })).error, "invalid_credentials", "otro RUT no se ve afectado");
});
