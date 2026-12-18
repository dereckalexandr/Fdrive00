// Fase 4: WhatsApp propio de cada automotora. Lo que más importa: ninguna usa las credenciales de otra ni las de la plataforma.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { iniciarFuncion, api, nuevaIp, loginAdmin, crm, db, meta, manejar, correos, entorno } from "./helpers/api-env.mjs";
import { cifrar, descifrar, validarWhatsapp, validarCorreo, validarIa, validarAds, olvidarConexiones } from "../supabase/functions/api/conexiones-core.js";

const DF = "df000000-0000-4000-8000-000000000001";
const DATOS = { token: "EAAtokenPropioDeAutoLuna123456", phoneNumberId: "555000111", wabaId: "777000222", appSecret: "abcdef0123456789abcdef0123456789" };
let admin, luna, alta, conexion;

before(async () => {
  await iniciarFuncion();
  admin = await loginAdmin();
  alta = await crm(admin, "empresas.create", { datos: { codigo: "autoluna", nombre: "Auto Luna", plan: "pro", adminEmail: "jefe@autoluna.cl" } });
  nuevaIp();
  luna = (await api({ action: "adminLogin", email: alta.admin.email, password: alta.admin.clave, empresa: "autoluna" })).token;
});

const enviarAviso = async (empresa, secreto, phoneId, from) => {
  const cuerpo = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "X", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: phoneId }, contacts: [{ profile: { name: "Cliente" }, wa_id: from }], messages: [{ from, id: `wamid.${from}.${phoneId}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "hola" } }] } }] }] });
  const firma = "sha256=" + createHmac("sha256", secreto).update(cuerpo).digest("hex");
  const res = await manejar(new Request(`http://x/api?whatsapp=1${empresa ? `&empresa=${empresa}` : ""}`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": firma }, body: cuerpo }));
  return res.status;
};

test("Cifrado: solo la misma empresa con el mismo secreto puede abrirlo", async () => {
  const c = await cifrar("secreto-servidor", "empresa-a", { WA_TOKEN: "abc" });
  assert.ok(!c.includes("abc"));
  assert.deepEqual(await descifrar("secreto-servidor", "empresa-a", c), { WA_TOKEN: "abc" });
  assert.deepEqual(await descifrar("secreto-servidor", "empresa-b", c), {});
  assert.deepEqual(await descifrar("otro", "empresa-a", c), {});
  assert.equal(validarWhatsapp({ ...DATOS, phoneNumberId: "+56 9" }).error, "numero_invalido");
});

test("Antes de conectar, la empresa no puede usar el WhatsApp de la primera", async () => {
  conexion = await crm(luna, "conexiones.get");
  assert.equal(conexion.status, 200, JSON.stringify(conexion));
  assert.equal(conexion.conectado, false);
  assert.match(conexion.webhook, /whatsapp=1&empresa=autoluna$/);
  assert.ok(conexion.verifyToken.length >= 24);
  assert.equal((await api({ action: "ventas", token: luna, op: "wa.estado" })).configurado, false);
  // Ni el secreto ni el token de verificación de la plataforma abren su webhook.
  assert.notEqual(await enviarAviso("autoluna", "secreto-app-prueba", "PNID1", "56911112222"), 200);
  const get = await manejar(new Request("http://x/api?whatsapp=1&empresa=autoluna&hub.mode=subscribe&hub.verify_token=verificar-prueba-123&hub.challenge=1"));
  assert.equal(get.status, 403);
});

test("La primera empresa no usa esta pantalla", async () => {
  assert.equal((await crm(admin, "conexiones.get")).status, 409);
});

test("Guardar: se cifra, no se devuelve ni queda en la bitácora", async () => {
  const r = await crm(luna, "conexiones.guardar", { datos: DATOS });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.conectado, true);
  for (const secreto of [DATOS.token, DATOS.appSecret]) {
    assert.ok(!JSON.stringify(r).includes(secreto));
    assert.ok(!JSON.stringify(db.tablas.kv_store).includes(secreto));
    assert.ok(!JSON.stringify(db.tablas.bitacora).includes(secreto));
  }
  assert.equal((await api({ action: "ventas", token: luna, op: "wa.estado" })).configurado, true);
});

test("El webhook propio recibe en su cuenta; con la firma de otra, se rechaza", async () => {
  const get = await manejar(new Request(`http://x/api?whatsapp=1&empresa=autoluna&hub.mode=subscribe&hub.verify_token=${conexion.verifyToken}&hub.challenge=4321`));
  assert.equal(await get.text(), "4321");
  assert.equal(await enviarAviso("autoluna", "secreto-app-prueba", DATOS.phoneNumberId, "56933334444"), 401);
  assert.equal(await enviarAviso("", DATOS.appSecret, DATOS.phoneNumberId, "56933334444"), 401);
  assert.equal(await enviarAviso("autoluna", DATOS.appSecret, DATOS.phoneNumberId, "56933334444"), 200);
  const conv = db.tablas.wa_conversaciones.filter((c) => c.telefono === "56933334444");
  assert.equal(conv.length, 1);
  assert.equal(conv[0].empresa_id, alta.empresa.id);
  assert.equal(db.tablas.wa_conversaciones.filter((c) => c.empresa_id === DF).length, 0);
  assert.equal(await enviarAviso("no-existe", DATOS.appSecret, DATOS.phoneNumberId, "56933334444"), 404);
});

test("Al responder usa SU número y SU token", async () => {
  const antes = meta.llamadas.length;
  const conv = db.tablas.wa_conversaciones.find((c) => c.telefono === "56933334444");
  const r = await api({ action: "ventas", token: luna, op: "wa.enviar", id: conv.id, texto: "Hola, te ayudamos" });
  assert.equal(r.status, 200, JSON.stringify(r));
  const nuevas = meta.llamadas.slice(antes);
  assert.ok(nuevas.some((l) => l.ruta.endsWith(`/${DATOS.phoneNumberId}/messages`)));
  assert.ok(nuevas.every((l) => l.auth === `Bearer ${DATOS.token}`), JSON.stringify(nuevas.map((l) => l.auth)));
});

test("Si baja a Gratuito o se desconecta, deja de usarse", async () => {
  await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { plan: "gratuito" } });
  olvidarConexiones();
  assert.notEqual(await enviarAviso("autoluna", DATOS.appSecret, DATOS.phoneNumberId, "56955556666"), 200);
  const g = await crm(luna, "conexiones.get");
  assert.equal(g.whatsappDisponible, false);
  assert.equal((await crm(luna, "conexiones.guardar", { datos: DATOS })).status, 403);
  await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { plan: "pro" } });
  assert.equal((await crm(luna, "conexiones.quitar")).conectado, false);
  assert.equal((await api({ action: "ventas", token: luna, op: "wa.estado" })).configurado, false);
});

const CORREO = { apiKey: "re_claveDeAutoLuna1234567890", desde: "Auto Luna <avisos@autoluna.cl>" };
test("Correo propio: sin conectar no sale nada; conectado, sale desde SU dominio y con SU clave", async () => {
  const id = alta.empresa.id;
  const local = db.tablas.locales.find((l) => l.empresa_id === id).id;
  (db.tablas.vehiculos ||= []).push({ id: "5a000000-0000-4000-8000-0000000000bb", empresa_id: id, local_id: local, marca: "Kia", modelo: "Rio", anio: 2022, km: 1000, estado: "disponible", activo: true, precio_lista: 9000000, fotos: [] });
  const lead = (nombre) => { nuevaIp(); return api({ action: "public", op: "solicitud", empresa: "autoluna", vehiculoId: "5a000000-0000-4000-8000-0000000000bb", tipo: "consulta", nombre, codigoPais: "56", telefono: "912345679", email: "v@cliente.cl", mensaje: "Hola", acepta: true, abiertoEn: Date.now() - 20_000, web: "" }); };
  let antes = correos.length;
  await lead("Cliente Uno"); await new Promise((r) => setTimeout(r, 50));
  assert.equal(correos.length, antes, "sin cuenta propia no sale ningún correo (menos con la de la plataforma)");
  assert.equal((await crm(luna, "conexiones.guardar_correo", { datos: { ...CORREO, desde: "Luna <avisos@pistacrm.com>" } })).error, "dominio_de_la_plataforma");
  assert.equal((await crm(luna, "conexiones.guardar_correo", { datos: { ...CORREO, desde: "x@mail.resend.dev" } })).error, "dominio_de_la_plataforma");
  assert.equal((await crm(luna, "conexiones.guardar_correo", { datos: { ...CORREO, apiKey: "EAAnoesresend" } })).error, "clave_correo_invalida");
  const r = await crm(luna, "conexiones.guardar_correo", { datos: CORREO });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.correo.conectado, true);
  assert.ok(!JSON.stringify(r).includes(CORREO.apiKey) && !JSON.stringify(db.tablas.kv_store).includes(CORREO.apiKey) && !JSON.stringify(db.tablas.bitacora).includes(CORREO.apiKey));
  antes = correos.length;
  await lead("Cliente Dos"); await new Promise((r2) => setTimeout(r2, 80));
  const nuevos = correos.slice(antes);
  assert.ok(nuevos.length > 0, "el aviso del lead sale");
  for (const c of nuevos) { assert.equal(c.from, "Auto Luna <avisos@autoluna.cl>"); assert.equal(c.auth, "Bearer " + CORREO.apiKey); }
  assert.equal((await crm(luna, "conexiones.quitar_correo")).correo.conectado, false);
});
test("Validar correo: acepta solo la dirección y limpia el nombre", () => {
  assert.deepEqual(validarCorreo({ apiKey: "re_abcdefghijklmnopqrst", desde: "ventas@midominio.cl" }).value, { RESEND_API_KEY: "re_abcdefghijklmnopqrst", MAIL_FROM: "ventas@midominio.cl" });
  assert.equal(validarCorreo({ apiKey: "re_abcdefghijklmnopqrst", desde: "Mi <Auto> <a@b.cl>" }).ok, false);
});

test("IA propia: solo en planes que la incluyen, con la clave de la empresa y nunca la de la plataforma", async () => {
  entorno.ANTHROPIC_API_KEY = "sk-ant-plataforma-secreta-000000";
  assert.equal(validarIa({ apiKey: "sk-ant-corta" }).error, "clave_ia_invalida");
  // Pro no incluye el asistente con IA.
  const g = await crm(luna, "conexiones.get");
  assert.equal(g.iaDisponible, false);
  assert.equal((await crm(luna, "conexiones.guardar_ia", { datos: { apiKey: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" } })).status, 403);
  // Enterprise sí; antes de guardar su clave, no hereda la de la plataforma.
  await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { plan: "enterprise" } });
  olvidarConexiones();
  assert.equal((await api({ action: "ventas", token: luna, op: "wa.bot_estado" })).ia.claveCargada, false, "no usa la clave de la plataforma");
  const r = await crm(luna, "conexiones.guardar_ia", { datos: { apiKey: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" } });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.ia.conectada, true);
  for (const t of [JSON.stringify(r), JSON.stringify(db.tablas.kv_store), JSON.stringify(db.tablas.bitacora)]) assert.ok(!t.includes("abcdefghijklmnopqrstuvwxyz"));
  assert.equal((await api({ action: "ventas", token: luna, op: "wa.bot_estado" })).ia.claveCargada, true);
  assert.equal((await crm(luna, "conexiones.quitar_ia")).ia.conectada, false);
  assert.equal((await api({ action: "ventas", token: luna, op: "wa.bot_estado" })).ia.claveCargada, false);
  delete entorno.ANTHROPIC_API_KEY;
});

test("Ads propio: cuenta y token de la empresa, leads de Google con su clave y nunca los de la plataforma", async () => {
  Object.assign(entorno, { META_AD_ACCOUNT_ID: "998877", META_ADS_TOKEN: "EAAplataformaAds0000000000000", GOOGLE_ADS_LEAD_KEY: "clave-de-la-plataforma-g" });
  await crm(admin, "empresas.update", { id: alta.empresa.id, cambios: { plan: "enterprise" } });
  olvidarConexiones();
  assert.equal(validarAds({ cuenta: "abc", token: "EAAtokenLargoDeAdsDePrueba123" }).error, "cuenta_ads_invalida");
  const estado = () => api({ action: "ventas", token: luna, op: "marketing.ads.estado" });
  const meta0 = (await estado()).plataformas.find((p) => p.plataforma === "meta");
  assert.equal(meta0.configurado, false, "no hereda la cuenta de la plataforma");
  const r = await crm(luna, "conexiones.guardar_ads", { datos: { cuenta: "act_445566", token: "EAAtokenPropioDeAdsLuna0001" } });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.ads.cuenta, "445566");
  assert.ok(r.ads.claveGoogle.length >= 24);
  for (const t of [JSON.stringify(db.tablas.kv_store), JSON.stringify(db.tablas.bitacora)]) assert.ok(!t.includes("EAAtokenPropioDeAdsLuna0001"));
  const antes = meta.llamadas.length;
  const meta1 = (await estado()).plataformas.find((p) => p.plataforma === "meta");
  assert.equal(meta1.configurado, true);
  const usadas = meta.llamadas.slice(antes).filter((l) => l.ruta.includes("act_"));
  assert.ok(usadas.length > 0 && usadas.every((l) => l.ruta.includes("act_445566") && l.auth === "Bearer EAAtokenPropioDeAdsLuna0001"), JSON.stringify(usadas));
  // Formularios de Google: solo con la clave de esa empresa.
  const lead = (clave, empresa) => manejar(new Request(`http://x/api?googleleads=1${empresa ? "&empresa=" + empresa : ""}`, { method: "POST", body: JSON.stringify({ lead_id: "g-luna-1", campaign_id: 1, form_id: 2, google_key: clave, is_test: false, user_column_data: [{ column_id: "FULL_NAME", string_value: "Ana Luna" }, { column_id: "PHONE_NUMBER", string_value: "+56 9 4444 5555" }] }) }));
  assert.equal((await lead("clave-de-la-plataforma-g", "autoluna")).status, 401);
  assert.equal((await lead(r.ads.claveGoogle, "")).status, 401);
  assert.equal((await lead(r.ads.claveGoogle, "autoluna")).status, 200);
  assert.ok(db.tablas.leads.some((l) => l.empresa_id === alta.empresa.id && l.fuente === "Google Ads"));
  assert.equal((await crm(luna, "conexiones.quitar_ads")).ads.conectada, false);
  for (const k of ["META_AD_ACCOUNT_ID", "META_ADS_TOKEN", "GOOGLE_ADS_LEAD_KEY"]) delete entorno[k];
});
