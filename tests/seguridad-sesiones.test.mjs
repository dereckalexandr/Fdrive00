// Cambiar o reiniciar una clave cierra las sesiones abiertas con la anterior (personal y administradores).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, api, nuevaIp, loginAdmin, crm } from "./helpers/api-env.mjs";

let admin, local, alta, c;
const CLAVE = "Prueba12345";
const NUEVA = "Nueva12345Segura";
const entrarUsuario = (rut, password) => { nuevaIp(); return api({ action: "userLogin", rut, password }); };
const vale = async (token) => (await api({ action: "ventas", token, op: "catalogos" })).error !== "unauthorized";

before(async () => {
  await iniciarFuncion();
  admin = await loginAdmin();
  local = (await crm(admin, "locales.create", { nombre: "Casa matriz" })).local.id;
  alta = await crm(admin, "empresas.create", { datos: { codigo: "autonorte", nombre: "Auto Norte", plan: "pro", adminEmail: "jefe@autonorte.cl" } });
});

test("Personal: al cambiar su propia clave, las otras sesiones se cierran y la actual continúa", async () => {
  c = await crm(admin, "usuarios.create", { datos: { nombre: "Eva Uno", rut: "12.345.678-5", roles: ["ejecutivo"], localId: local, extra: { otorgar: ["ventas.operar"], quitar: [] } }, clave: CLAVE });
  assert.equal(c.status, 200, JSON.stringify(c));
  const a = await entrarUsuario("12.345.678-5", CLAVE);
  const b = await entrarUsuario("12.345.678-5", CLAVE); // otro dispositivo
  assert.ok(await vale(a.token) && await vale(b.token));
  nuevaIp();
  const r = await api({ action: "userChangePassword", token: a.token, actual: CLAVE, nueva: NUEVA });
  assert.ok(r.token, "devuelve una sesión nueva");
  assert.equal(await vale(b.token), false, "el otro dispositivo queda cerrado");
  assert.equal(await vale(a.token), false, "el token anterior ya no sirve");
  assert.equal(await vale(r.token), true, "la sesión nueva sí");
  assert.equal((await entrarUsuario("12.345.678-5", CLAVE)).error, "invalid_credentials");
  assert.ok((await entrarUsuario("12.345.678-5", NUEVA)).token);
});

test("Personal: si el administrador reinicia su clave, sus sesiones se cierran", async () => {
  const s = await entrarUsuario("12.345.678-5", NUEVA);
  assert.ok(await vale(s.token));
  const id = c.usuario.id;
  assert.equal((await crm(admin, "usuarios.resetClave", { id })).status, 200);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(await vale(s.token), false);
});

test("Administrador de empresa: con una clave nueva, su sesión anterior se cierra", async () => {
  nuevaIp();
  const t = (await api({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: "autonorte" })).token;
  assert.equal((await api({ action: "crm", token: t, op: "empresas.get" })).error, undefined);
  assert.equal((await crm(admin, "empresas.nueva_clave", { id: alta.empresa.id, email: "otro@autonorte.cl" })).status, 200);
  assert.equal((await api({ action: "crm", token: t, op: "empresas.get" })).error, "unauthorized");
});

test("La cuenta maestra no se ve afectada por las claves de otros", async () => {
  assert.equal((await api({ action: "crm", token: admin, op: "empresas.get" })).error, undefined);
});
