import { test } from "node:test";
import assert from "node:assert/strict";
import { aBase32, deBase32, codigoDePaso, verificarTotp, uriOtpauth, generarSecreto, generarCodigosRespaldo, huellaCodigo, pareceCodigoRespaldo, normalizarCodigoRespaldo } from "../supabase/functions/api/totp-core.js";

// Vectores del RFC 6238 (secreto ASCII «12345678901234567890», SHA-1, 8 dígitos).
const SECRETO = aBase32(new TextEncoder().encode("12345678901234567890"));
test("RFC 6238: los códigos coinciden con los vectores oficiales", async () => {
  for (const [t, esperado] of [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]]) {
    assert.equal(await codigoDePaso(SECRETO, Math.floor(t / 30), 8), esperado, `t=${t}`);
  }
  assert.equal(await codigoDePaso(SECRETO, 1, 6), "287082", "6 dígitos = los 6 últimos");
});
test("Base32: ida y vuelta, y rechaza caracteres ajenos", () => {
  for (const n of [1, 5, 20, 33]) { const b = crypto.getRandomValues(new Uint8Array(n)); assert.deepEqual(deBase32(aBase32(b)), b); }
  assert.equal(aBase32(new TextEncoder().encode("foobar")), "MZXW6YTBOI");
  assert.deepEqual(deBase32("mzxw 6ytb-oi"), new TextEncoder().encode("foobar"));
  assert.throws(() => deBase32("ABC1!"));
});
test("Verificación: tolera ±1 paso, rechaza lo demás y no deja reutilizar un código", async () => {
  const t = 1_700_000_000_000; const paso = Math.floor(t / 30000);
  const cod = (p) => codigoDePaso(SECRETO, p);
  assert.deepEqual(await verificarTotp(SECRETO, await cod(paso), t), { ok: true, paso });
  assert.equal((await verificarTotp(SECRETO, await cod(paso - 1), t)).ok, true, "reloj atrasado");
  assert.equal((await verificarTotp(SECRETO, await cod(paso + 1), t)).ok, true, "reloj adelantado");
  assert.equal((await verificarTotp(SECRETO, await cod(paso - 2), t)).ok, false, "muy viejo");
  assert.equal((await verificarTotp(SECRETO, "000000", t)).ok === (await cod(paso) === "000000"), true);
  assert.equal((await verificarTotp(SECRETO, await cod(paso), t, paso)).ok, false, "ya usado");
  assert.equal((await verificarTotp(SECRETO, await cod(paso + 1), t, paso)).ok, true, "uno posterior sí");
  for (const malo of ["", "12345", "1234567", "abcdef", null, undefined]) assert.equal((await verificarTotp(SECRETO, malo, t)).ok, false, String(malo));
  assert.equal((await verificarTotp(SECRETO, ` ${(await cod(paso)).slice(0, 3)} ${(await cod(paso)).slice(3)} `, t)).ok, true, "acepta espacios");
});
test("Dirección para la aplicación y secretos nuevos", () => {
  const s = generarSecreto();
  assert.match(s, /^[A-Z2-7]{32}$/);
  assert.notEqual(s, generarSecreto());
  const u = uriOtpauth({ secreto: s, cuenta: "ana@x.cl", emisor: "Pista (Drive Futuro)" });
  assert.match(u, /^otpauth:\/\/totp\/Pista%20\(Drive%20Futuro\):ana%40x\.cl\?secret=[A-Z2-7]{32}&issuer=Pista%20\(Drive%20Futuro\)&algorithm=SHA1&digits=6&period=30$/);
});
test("Códigos de respaldo: formato, unicidad y huella estable", async () => {
  const c = generarCodigosRespaldo(8);
  assert.equal(new Set(c).size, 8);
  for (const x of c) { assert.match(x, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/); assert.ok(pareceCodigoRespaldo(x)); }
  assert.equal(await huellaCodigo("s", c[0]), await huellaCodigo("s", c[0].toLowerCase().replace("-", " ")));
  assert.notEqual(await huellaCodigo("s", c[0]), await huellaCodigo("otro", c[0]));
  assert.equal(normalizarCodigoRespaldo("ab-cd 12"), "ABCD12");
});
