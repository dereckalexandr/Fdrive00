// Piezas puras del traslado de base (el resto se ejecuta contra proyectos reales y se verifica con huellas).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { ordenEsquema, validarDestino, diferencias, entreComillas, ORIGEN, EXCLUIR } from "../scripts/migrar-base.mjs";

test("El esquema se aplica con los dos archivos base primero y el de empresas al final; los archivos de una sola vez se omiten", () => {
  const o = ordenEsquema(readdirSync(new URL("../", import.meta.url)));
  assert.deepEqual(o.slice(0, 2), ["supabase-setup.sql", "supabase-crm-setup.sql"]);
  assert.deepEqual(o.slice(-3), ["supabase-crm-empresas.sql", "supabase-crm-empresas-unicos.sql", "supabase-crm-empresas-integridad.sql"]);
  for (const f of EXCLUIR) assert.ok(!o.includes(f), f);
  assert.ok(o.includes("supabase-crm-archivos.sql") && o.includes("supabase-crm-whatsapp.sql"));
  assert.equal(new Set(o).size, o.length);
});

test("El destino debe ser una referencia válida y nunca el proyecto actual", () => {
  assert.equal(validarDestino("abcdefghijklmnopqrst"), "abcdefghijklmnopqrst");
  assert.throws(() => validarDestino(ORIGEN), /proyecto actual/);
  for (const mal of ["", undefined, "corto", "ABCDEFGHIJKLMNOPQRST", "abcdefghijklmnopqrst1"]) assert.throws(() => validarDestino(mal));
});

test("Las diferencias entre huellas detectan filas distintas, contenido distinto y tablas que faltan", () => {
  const a = { x: { n: 2, h: "a" }, y: { n: 1, h: "b" }, z: { n: 0, h: "c" } };
  assert.deepEqual(diferencias(a, JSON.parse(JSON.stringify(a))), []);
  assert.deepEqual(diferencias(a, { ...a, x: { n: 3, h: "a" } }), ["x"]);
  assert.deepEqual(diferencias(a, { ...a, y: { n: 1, h: "q" } }), ["y"]);
  assert.deepEqual(diferencias(a, { x: a.x, y: a.y }), ["z"]);
});

test("Los datos van entre delimitadores que no aparecen dentro de ellos", () => {
  assert.equal(entreComillas("[1]"), "$mig$[1]$mig$");
  const c = entreComillas('["$mig$ y más"]');
  assert.match(c, /^\$migx\$/);
  assert.ok(c.endsWith("$migx$"));
});
