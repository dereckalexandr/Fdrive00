// La API solo se entrega a las páginas de Pista cuando se usa desde un navegador.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { iniciarFuncion, manejar, entorno } from "./helpers/api-env.mjs";
import { origenPermitido } from "../supabase/functions/api/cors-core.js";

before(iniciarFuncion);
const url = "http://x/api";
const post = (origin) => manejar(new Request(url, { method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify({ action: "marca" }) }));
const acao = (r) => r.headers.get("access-control-allow-origin");

test("Orígenes: las páginas de Pista y el desarrollo local sí; cualquier otra no", () => {
  for (const o of ["https://app.pistacrm.com", "https://pistacrm.com", "https://www.pistacrm.com", "https://fdrive02.vercel.app", "http://localhost:5173", "http://127.0.0.1:5199"]) assert.equal(origenPermitido(o), true, o);
  for (const o of ["https://evil.com", "https://app.pistacrm.com.evil.com", "http://app.pistacrm.com", "https://pistacrm.com:8443", "https://otro.vercel.app", "null", "", undefined, "http://localhost.evil.com"]) assert.equal(origenPermitido(o), false, String(o));
  assert.equal(origenPermitido("https://nuevo.cl", "https://nuevo.cl/, https://otro.cl"), true);
});

test("Una petición desde una página permitida recibe su origen; desde otra, ninguno", async () => {
  const ok = await post("https://app.pistacrm.com");
  assert.equal(acao(ok), "https://app.pistacrm.com");
  assert.match(ok.headers.get("vary") || "", /Origin/i);
  assert.equal(acao(await post("https://evil.com")), null);
  assert.equal(acao(await post("")), null, "sin origen (servidor a servidor) no hace falta");
  assert.equal((await post("https://evil.com")).status, (await post("https://app.pistacrm.com")).status, "la respuesta es la misma: solo cambia lo que el navegador entrega");
});

test("La consulta previa del navegador: permitida solo para páginas de Pista", async () => {
  const pre = (origin) => manejar(new Request(url, { method: "OPTIONS", headers: { origin, "access-control-request-method": "POST" } }));
  const ok = await pre("https://fdrive02.vercel.app");
  assert.equal(ok.status, 204);
  assert.equal(acao(ok), "https://fdrive02.vercel.app");
  assert.match(ok.headers.get("access-control-allow-headers") || "", /content-type/);
  const mal = await pre("https://evil.com");
  assert.equal(mal.status, 403);
  assert.equal(acao(mal), null);
});

test("El secreto ORIGENES_PERMITIDOS suma un dominio sin tocar el código", async () => {
  entorno.ORIGENES_PERMITIDOS = "https://sitio.midominio.cl";
  assert.equal(acao(await post("https://sitio.midominio.cl")), "https://sitio.midominio.cl");
  delete entorno.ORIGENES_PERMITIDOS;
  assert.equal(acao(await post("https://sitio.midominio.cl")), null);
});
