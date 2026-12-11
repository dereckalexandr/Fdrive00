// El cliente «con empresa»: todo lo que lee o escribe queda acotado a la automotora de la sesión.
import test from "node:test";
import assert from "node:assert/strict";
import { conEmpresa, esEmpresaId, estaAcotado, EMPRESA_BASE, TABLAS_GLOBALES } from "../supabase/functions/api/empresa-core.js";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

// Cliente falso que registra cada llamada encadenada.
function falso() {
  const log = [];
  const cadena = (tabla, op, args) => {
    const reg = { tabla, op, args, filtros: [] };
    log.push(reg);
    const b = { eq: (c, v) => (reg.filtros.push([c, v]), b), select: (...a) => (reg.despues = a, b), then: (f) => f({ data: [], error: null }) };
    return b;
  };
  return {
    log,
    from: (t) => ({ select: (...a) => cadena(t, "select", a), insert: (...a) => cadena(t, "insert", a), upsert: (...a) => cadena(t, "upsert", a), update: (...a) => cadena(t, "update", a), delete: (...a) => cadena(t, "delete", a) }),
    rpc: (...a) => ({ rpc: a }),
    storage: { marca: "storage" },
  };
}

test("select, update y delete agregan el filtro de empresa", () => {
  const sb = falso();
  const e = conEmpresa(sb, A);
  e.from("leads").select("*");
  e.from("leads").update({ estado: "x" });
  e.from("leads").delete();
  for (const r of sb.log) assert.deepEqual(r.filtros, [["empresa_id", A]], r.op);
});

test("insert y upsert fuerzan la empresa en cada fila, aunque el código traiga otra", () => {
  const sb = falso();
  const e = conEmpresa(sb, A);
  e.from("leads").insert({ nombre: "x", empresa_id: B });
  e.from("leads").insert([{ nombre: "a" }, { nombre: "b", empresa_id: B }]);
  e.from("kv_store").upsert({ key: "k", value: "v", empresa_id: B }, { onConflict: "key" });
  assert.equal(sb.log[0].args[0].empresa_id, A);
  assert.deepEqual(sb.log[1].args[0].map((f) => f.empresa_id), [A, A]);
  assert.equal(sb.log[2].args[0].empresa_id, A);
});

test("upsert usa la clave por empresa y no duplica empresa_id", () => {
  const sb = falso();
  const e = conEmpresa(sb, A);
  e.from("kv_store").upsert({ key: "k" }, { onConflict: "key" });
  e.from("x").upsert({ a: 1 }, { onConflict: "empresa_id,a" });
  e.from("x").upsert({ a: 1 }, { onConflict: "a, b" });
  e.from("x").upsert({ a: 1 });
  assert.equal(sb.log[0].args[1].onConflict, "empresa_id,key");
  assert.equal(sb.log[1].args[1].onConflict, "empresa_id,a");
  assert.equal(sb.log[2].args[1].onConflict, "empresa_id,a,b");
  assert.equal(sb.log[3].args[1], undefined);
});

test("las tablas globales pasan sin filtro ni empresa", () => {
  const sb = falso();
  const e = conEmpresa(sb, A);
  for (const t of TABLAS_GLOBALES) {
    const q = e.from(t);
    assert.ok(typeof q.select === "function");
  }
  e.from("patentes_consultadas").select("*");
  assert.deepEqual(sb.log[0].filtros, []);
});

test("dos empresas nunca comparten filtro", () => {
  const sb = falso();
  conEmpresa(sb, A).from("leads").select("*");
  conEmpresa(sb, B).from("leads").select("*");
  assert.deepEqual(sb.log.map((r) => r.filtros[0][1]), [A, B]);
});

test("rpc y storage se entregan tal cual; el cliente queda marcado como acotado", () => {
  const sb = falso();
  const e = conEmpresa(sb, A);
  assert.deepEqual(e.rpc("f", {}), { rpc: ["f", {}] });
  assert.equal(e.storage.marca, "storage");
  assert.ok(estaAcotado(e));
  assert.ok(!estaAcotado(sb));
  assert.equal(e.empresaId, A);
});

test("una empresa inválida se rechaza (nunca se cae a «sin filtro»)", () => {
  for (const mal of [undefined, null, "", "df", "1; drop table leads", 5, {}]) assert.throws(() => conEmpresa(falso(), mal), /empresa inválida/);
  assert.ok(esEmpresaId(EMPRESA_BASE));
  assert.ok(!esEmpresaId("no-es-uuid"));
});
