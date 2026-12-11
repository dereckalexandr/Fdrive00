// Traslado de la base a otro proyecto: la función usa DB_URL / DB_SERVICE_KEY si existen y tiene un modo mantenimiento (CONGELADO=1).
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { iniciarFuncion, api, nuevaIp, obtener, entorno, manejar } from "./helpers/api-env.mjs";

before(async () => { await iniciarFuncion(); });
afterEach(() => { delete entorno.CONGELADO; nuevaIp(); });

test("Sin DB_URL ni DB_SERVICE_KEY la función usa su propio proyecto", () => {
  assert.deepEqual(globalThis.__clienteArgs.slice(0, 2), ["http://x", "k"]);
});

test("El código elige DB_URL y DB_SERVICE_KEY antes que las del propio proyecto, y sin ellas vuelve a las anteriores", () => {
  const src = readFileSync(new URL("../supabase/functions/api/index.ts", import.meta.url), "utf8");
  assert.match(src, /Deno\.env\.get\("DB_URL"\) \|\| Deno\.env\.get\("SUPABASE_URL"\)/);
  assert.match(src, /Deno\.env\.get\("DB_SERVICE_KEY"\) \|\| Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/);
});

test("Con CONGELADO=1 todo responde 503 «mantenimiento» (también el chequeo de salud y los webhooks) y al quitarlo vuelve a funcionar", async () => {
  entorno.CONGELADO = "1";
  const r = await api({ action: "public", op: "catalogo" });
  assert.equal(r.status, 503);
  assert.equal(r.error, "mantenimiento");
  assert.equal((await obtener("?health=1")).status, 503);
  const wa = await manejar(new Request("http://x/api?whatsapp=1", { method: "POST", body: "{}" }));
  assert.equal(wa.status, 503);
  delete entorno.CONGELADO;
  assert.equal((await obtener("?health=1")).status, 200);
});

test("OPTIONS (permisos del navegador) sigue respondiendo en mantenimiento", async () => {
  entorno.CONGELADO = "1";
  assert.equal((await manejar(new Request("http://x/api", { method: "OPTIONS" }))).status, 204);
});
