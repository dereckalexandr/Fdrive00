// Segundo factor (TOTP) de los administradores: activar, ingresar con él, respaldo, anti-reutilización, límites y recuperación.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, api, nuevaIp, crm, db, ADMIN_EMAIL, ADMIN_PW } from "./helpers/api-env.mjs";
import { codigoDePaso, pasoActual } from "../supabase/functions/api/totp-core.js";

let master, secreto, respaldo;
const ingresar = (extra = {}) => { nuevaIp(); return api({ action: "adminLogin", email: ADMIN_EMAIL, password: ADMIN_PW, ...extra }); };
const segundo = (ticket, code) => { nuevaIp(); return api({ action: "adminLogin2fa", ticket, code }); };
const codigo = (delta = 0) => codigoDePaso(secreto, pasoActual() + delta);

before(async () => { await iniciarFuncion(); master = (await ingresar()).token; });

test("Sin segundo factor, el ingreso es como siempre", async () => {
  assert.ok(master);
  assert.deepEqual(await crm(master, "seguridad.mfa_estado"), { status: 200, activo: false, pendiente: false, codigosRestantes: 0 });
});

test("Activar: entrega el secreto, exige un código válido y da códigos de respaldo una sola vez", async () => {
  const i = await crm(master, "seguridad.mfa_iniciar");
  assert.match(i.secret, /^[A-Z2-7]{32}$/);
  assert.ok(i.uri.startsWith("otpauth://totp/Pista:") && i.uri.includes(`secret=${i.secret}`));
  secreto = i.secret;
  assert.equal((await crm(master, "seguridad.mfa_estado")).pendiente, true);
  assert.equal((await ingresar()).token !== undefined, true, "pendiente todavía no exige nada");
  assert.equal((await crm(master, "seguridad.mfa_activar", { code: "000000" })).error, "codigo_incorrecto");
  const a = await crm(master, "seguridad.mfa_activar", { code: await codigo() });
  assert.equal(a.status, 200, JSON.stringify(a));
  assert.equal(a.codigos.length, 8);
  respaldo = a.codigos;
  assert.deepEqual((await crm(master, "seguridad.mfa_estado")).codigosRestantes, 8);
  assert.equal((await crm(master, "seguridad.mfa_iniciar")).error, "ya_activo");
  // Nada de esto queda a la vista: ni el secreto ni los códigos en la base.
  const todo = JSON.stringify(db.tablas.kv_store);
  assert.ok(!todo.includes(secreto) && !respaldo.some((c) => todo.includes(c)) && !JSON.stringify(db.tablas.bitacora).includes(secreto));
});

test("Con el segundo factor activo, la clave sola no abre sesión", async () => {
  const r = await ingresar();
  assert.equal(r.requiere_2fa, true);
  assert.equal(r.token, undefined);
  assert.ok(r.ticket);
  // El comprobante no sirve como sesión.
  assert.equal((await api({ action: "crm", token: r.ticket, op: "seguridad.mfa_estado" })).error, "unauthorized");
  assert.equal((await segundo(r.ticket, "123456")).error, "codigo_incorrecto");
  assert.equal((await segundo("basura", "123456")).error, "ticket_vencido");
});

test("El código correcto abre sesión; el mismo código no sirve dos veces", async () => {
  const r = await ingresar();
  // El de la activación ya se usó: hay que esperar el siguiente paso (se prueba con el código del paso siguiente).
  const ok = await segundo(r.ticket, await codigo(1));
  assert.ok(ok.token, JSON.stringify(ok));
  assert.equal((await api({ action: "crm", token: ok.token, op: "seguridad.mfa_estado" })).activo, true);
  const r2 = await ingresar();
  assert.equal((await segundo(r2.ticket, await codigo(1))).error, "codigo_incorrecto", "reutilizado");
});

test("Código de respaldo: sirve una vez y se gasta", async () => {
  const r = await ingresar();
  const ok = await segundo(r.ticket, respaldo[0].toLowerCase());
  assert.ok(ok.token);
  assert.equal((await crm(ok.token, "seguridad.mfa_estado")).codigosRestantes, 7);
  const r2 = await ingresar();
  assert.equal((await segundo(r2.ticket, respaldo[0])).error, "codigo_incorrecto");
});

test("El segundo factor no se puede leer ni tocar por el almacenamiento general", async () => {
  for (const op of ["get", "set", "delete"]) assert.equal((await api({ action: "kv", token: master, op, key: "mfa::master", value: "x" })).error, "forbidden", op);
  const lista = await api({ action: "kv", token: master, op: "list", prefix: "" });
  assert.ok(!(lista.keys || []).some((k) => k.startsWith("mfa::") || k.startsWith("intentos::")));
});

test("Quitar o renovar los códigos exige un código, y los intentos malos se limitan", async () => {
  assert.equal((await crm(master, "seguridad.mfa_nuevos_codigos", { code: "111111" })).error, "codigo_incorrecto");
  assert.equal((await crm(master, "seguridad.mfa_quitar", {})).error, "codigo_incorrecto");
  const nuevos = await crm(master, "seguridad.mfa_nuevos_codigos", { code: respaldo[1] });
  assert.equal(nuevos.codigos.length, 8);
  assert.equal((await ingresar().then((r) => segundo(r.ticket, respaldo[2]))).error, "codigo_incorrecto", "los códigos viejos se invalidan al renovar");
  for (let i = 0; i < 12; i++) await ingresar().then((r) => segundo(r.ticket, "999999"));
  const r = await ingresar();
  assert.equal((await segundo(r.ticket, nuevos.codigos[0])).error, "too_many_attempts", "tras muchos fallos se bloquea");
});

test("Una automotora: su administrador activa el suyo y la cuenta maestra se lo quita si lo pierde", async () => {
  const alta = await crm(master, "empresas.create", { datos: { codigo: "automfa", nombre: "Auto Mfa", plan: "pro", adminEmail: "jefe@automfa.cl" } });
  assert.equal(alta.status, 200, JSON.stringify(alta));
  const entrar = () => { nuevaIp(); return api({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: "automfa" }); };
  const t = (await entrar()).token;
  const i = await crm(t, "seguridad.mfa_iniciar");
  const act = await crm(t, "seguridad.mfa_activar", { code: await codigoDePaso(i.secret, pasoActual()) });
  assert.equal(act.codigos.length, 8);
  assert.equal((await entrar()).requiere_2fa, true);
  // El de otra empresa no se mezcla: el de la maestra sigue siendo el suyo.
  assert.equal((await crm(t, "empresas.reset_2fa", { id: alta.empresa.id })).status, 403);
  assert.equal((await crm(master, "empresas.reset_2fa", { id: alta.empresa.id })).status, 200);
  assert.ok((await entrar()).token, "tras el reinicio vuelve a entrar solo con la clave");
});
