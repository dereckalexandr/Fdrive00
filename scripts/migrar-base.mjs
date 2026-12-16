// Traslado de la base de datos de Pista a otro proyecto de Supabase (por ejemplo, uno en São Paulo).
//
// Requiere haber iniciado sesión: npx supabase login --token <tu token>   (el mismo del despliegue)
// La función `api` se QUEDA en el proyecto actual: solo cambia a qué base apunta (secretos DB_URL y DB_SERVICE_KEY). Así no hay que volver a
// cargar los ~30 secretos ni cambiar las direcciones de los webhooks de Meta y Google, y volver atrás es quitar dos secretos.
//
// Uso:   node scripts/migrar-base.mjs <paso> <ref-del-proyecto-nuevo>
// Pasos, en orden (los cuatro primeros NO tocan el sistema en uso; solo leen el proyecto actual y escriben en el nuevo):
//   esquema     crea tablas, índices y el bucket «archivos» en el proyecto nuevo (aplica los supabase-crm-*.sql)
//   comparar    revisa que el esquema nuevo sea idéntico al actual (tablas, columnas, claves, índices, políticas, funciones)
//   datos       copia todas las filas y comprueba cada tabla con una huella (md5); vacía antes las tablas del destino
//   almacen     copia los archivos del bucket «archivos» y comprueba cada uno con su huella (sha256)
//   tareas      copia las tareas programadas (pg_cron) al proyecto nuevo
//   congelar    pone el sistema en modo mantenimiento (responde 503; Meta y Google reintentan solos)      [origen]
//   cortar      apunta la función a la base nueva y quita el modo mantenimiento                           [origen]
//   volver      quita DB_URL y DB_SERVICE_KEY: la función vuelve a la base anterior                       [origen]
//   latido      en la base ANTERIOR quita la tarea de alertas y deja un latido diario (evita que se pause)
// El destino nunca puede ser el proyecto actual. Los secretos y claves se leen y usan dentro de este programa y jamás se imprimen.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const ORIGEN = "lvcmstvcbbvltompunbr";
const SALTO = String.fromCharCode(10);

// Archivos de una sola vez que no definen esquema (corrigen o cargan datos): no se aplican en un proyecto vacío.
export const EXCLUIR = new Set(["supabase-crm-docs-vehiculo.sql", "supabase-crm-docs-vehiculo-limpieza.sql", "supabase-crm-empresa-datos.sql", "supabase-crm-empresas-unicos-b.sql"]);
const PRIMEROS = ["supabase-setup.sql", "supabase-crm-setup.sql"];
// empresas.sql agrega empresa_id a todas las tablas (va cuando todas existen); luego, lo que depende de esa columna.
const ULTIMOS = ["supabase-crm-empresas.sql", "supabase-crm-empresas-unicos.sql", "supabase-crm-empresas-integridad.sql"];

/** Orden en que se aplican los archivos de esquema. */
export function ordenEsquema(archivos) {
  const sql = archivos.filter((f) => /^supabase.*\.sql$/.test(f) && !EXCLUIR.has(f));
  const medio = sql.filter((f) => !PRIMEROS.includes(f) && !ULTIMOS.includes(f)).sort();
  return [...PRIMEROS.filter((f) => sql.includes(f)), ...medio, ...ULTIMOS.filter((f) => sql.includes(f))];
}

/** Ref de proyecto válido y distinto del actual (jamás se escribe en el proyecto en uso por este camino). */
export function validarDestino(ref) {
  if (!/^[a-z]{20}$/.test(String(ref || ""))) throw new Error("Indica la referencia del proyecto nuevo (20 letras minúsculas, está en la dirección del panel).");
  if (ref === ORIGEN) throw new Error("El destino no puede ser el proyecto actual.");
  return ref;
}

/** Une dos listas de huellas {tabla: {n, h}} y devuelve las tablas que difieren. */
export function diferencias(a, b) {
  const t = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return t.filter((x) => !a[x] || !b[x] || a[x].n !== b[x].n || a[x].h !== b[x].h);
}

/** Las filas de las tablas de datos y de la lista de comparación se mandan como texto entre delimitadores que no aparecen en los datos. */
export function entreComillas(json) {
  let d = "mig";
  while (json.includes(`$${d}$`)) d += "x";
  return `$${d}$${json}$${d}$`;
}

const run = (args, opts = {}) => spawnSync("npx", ["supabase", ...args], { shell: true, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, ...opts });
const esperar = (ms) => spawnSync("node", ["-e", `setTimeout(()=>{},${ms})`], { shell: true });
const tmp = () => mkdtempSync(join(tmpdir(), "pista-migrar-"));

/** Ejecuta SQL en un proyecto. `escribir` autoriza cambios (solo se usa con el proyecto nuevo). Devuelve las filas. Nunca imprime datos. */
function consulta(ref, texto, { escribir = false } = {}) {
  const dir = tmp();
  const archivo = join(dir, "q.sql");
  writeFileSync(archivo, texto);
  let ultimo = "";
  try {
    for (let intento = 1; intento <= 4; intento++) {
      const r = run(["db", "query", `--remote=${ref}`, "-f", `"${archivo}"`, escribir ? "--yes" : "--read-only"]);
      const m = /^\{/m.exec(r.stdout || "");
      if (r.status === 0 && m) {
        try {
          const out = JSON.parse(r.stdout.slice(m.index));
          if (out.error) { ultimo = JSON.stringify(out.error).slice(0, 400); if (!/timeout|temporar|connection/i.test(ultimo)) break; }
          else return Array.isArray(out.rows) ? out.rows : [];
        } catch { /* se reintenta */ }
      } else {
        ultimo = ((r.stderr || "") + (r.stdout || "").slice(0, 600)).replace(/\s+/g, " ").trim().slice(-500);
        if (/syntax error|already exists|does not exist|violates|permission denied/i.test(ultimo)) break; // error del SQL: reintentar no sirve
      }
      esperar(4000);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  throw new Error(`La consulta falló en ${ref}: ${ultimo}`);
}

const ident = (t) => `"${String(t).replace(/"/g, '""')}"`;
const tablasDe = (ref) => consulta(ref, "select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1").map((x) => x.t);

/** Claves del proyecto (se usan en memoria; no se imprimen). */
function claves(ref) {
  const r = run(["projects", "api-keys", "--project-ref", ref, "-o", "json"]);
  const m = /[\[{]/.exec(r.stdout || "");
  if (r.status !== 0 || !m) throw new Error(`No se pudieron leer las claves de ${ref}. ¿Iniciaste sesión?`);
  const lista = JSON.parse(r.stdout.slice(m.index));
  const k = (Array.isArray(lista) ? lista : lista.api_keys || []).find((x) => x.name === "service_role" || x.id === "service_role");
  if (!k || !(k.api_key || k.key)) throw new Error(`No se encontró la clave service_role de ${ref}.`);
  return { url: `https://${ref}.supabase.co`, servicio: k.api_key || k.key };
}

function secretos(ref, pares, quitar = []) {
  const dir = tmp();
  try {
    if (Object.keys(pares).length) {
      const f = join(dir, "s.env");
      writeFileSync(f, Object.entries(pares).map(([k, v]) => `${k}=${v}`).join(SALTO) + SALTO);
      const s = run(["secrets", "set", "--env-file", f, "--project-ref", ref, "--yes"]);
      if (s.status !== 0) throw new Error("No se pudo guardar un secreto: " + ((s.stderr || "") + (s.stdout || "")).replace(/\s+/g, " ").slice(-300));
    }
    if (quitar.length) {
      const u = run(["secrets", "unset", ...quitar, "--project-ref", ref, "--yes"]);
      if (u.status !== 0) throw new Error("No se pudo quitar un secreto: " + ((u.stderr || "") + (u.stdout || "")).replace(/\s+/g, " ").slice(-300));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/* ---------------------------------- pasos ---------------------------------- */
async function esquema(destino) {
  const archivos = ordenEsquema(readdirSync(process.cwd()));
  console.log(`Aplicando ${archivos.length} archivos de esquema en ${destino}`);
  for (const ext of ["pg_cron", "pg_net"]) {
    try { consulta(destino, `create extension if not exists ${ext};`, { escribir: true }); console.log(`  extensión ${ext}: ok`); }
    catch (e) { console.log(`  extensión ${ext}: no se pudo (${e.message.slice(0, 120)}). Actívala en el panel > Database > Extensions.`); }
  }
  let pendientes = archivos;
  for (let pasada = 1; pasada <= 6 && pendientes.length; pasada++) {
    const fallan = [];
    for (const f of pendientes) {
      try { consulta(destino, readFileSync(f, "utf8"), { escribir: true }); console.log(`  ✓ ${f}`); }
      catch (e) { fallan.push([f, e.message]); }
    }
    if (fallan.length === pendientes.length && pasada > 1) { // sin avance: algo es de verdad un error
      for (const [f, m] of fallan) console.log(`  ✗ ${f}: ${m.slice(0, 300)}`);
      throw new Error("Hay archivos que no se pudieron aplicar (arriba).");
    }
    pendientes = fallan.map(([f]) => f);
    if (pendientes.length) console.log(`  (reintento de ${pendientes.length} archivo(s) que dependían de otros)`);
  }
  if (pendientes.length) throw new Error("Quedaron archivos sin aplicar: " + pendientes.join(", "));
  console.log("Esquema aplicado. Siguiente: comparar.");
}

const SQL_FIRMA = `select jsonb_build_object(
 'columnas', (select coalesce(jsonb_agg(c order by c), '[]') from (select format('%s.%s %s %s %s', table_name, column_name, data_type, is_nullable, coalesce(column_default, '')) c from information_schema.columns where table_schema = 'public') x),
 'restricciones', (select coalesce(jsonb_agg(c order by c), '[]') from (select format('%s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) c from pg_constraint where connamespace = 'public'::regnamespace) x),
 'indices', (select coalesce(jsonb_agg(indexdef order by indexdef), '[]') from pg_indexes where schemaname = 'public'),
 'politicas', (select coalesce(jsonb_agg(c order by c), '[]') from (select format('%s %s %s %s %s', tablename, policyname, cmd, coalesce(qual, ''), coalesce(with_check, '')) c from pg_policies where schemaname = 'public') x),
 'seguridad_filas', (select coalesce(jsonb_agg(c order by c), '[]') from (select format('%s %s', relname, relrowsecurity) c from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r') x),
 'funciones', (select coalesce(jsonb_agg(replace(pg_get_functiondef(p.oid), E'\\r', '') order by p.proname), '[]') from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
 'disparadores', (select coalesce(jsonb_agg(pg_get_triggerdef(t.oid) order by t.tgname), '[]') from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'public'::regnamespace and not t.tgisinternal),
 'buckets', (select coalesce(jsonb_agg(format('%s %s %s', id, public, coalesce(file_size_limit::text, '')) order by id), '[]') from storage.buckets)
) as r`;

async function comparar(destino) {
  const a = consulta(ORIGEN, SQL_FIRMA)[0].r;
  const b = consulta(destino, SQL_FIRMA)[0].r;
  let difiere = false;
  for (const k of Object.keys(a)) {
    const A = new Set(a[k]); const B = new Set(b[k] || []);
    const faltan = [...A].filter((x) => !B.has(x)); const sobran = [...B].filter((x) => !A.has(x));
    console.log(`${k}: actual ${A.size} · nuevo ${B.size}${faltan.length || sobran.length ? "  ← DIFIERE" : "  ok"}`);
    for (const x of faltan.slice(0, 8)) console.log(`    falta en el nuevo: ${String(x).replace(/\s+/g, " ").slice(0, 220)}`);
    for (const x of sobran.slice(0, 8)) console.log(`    sobra en el nuevo: ${String(x).replace(/\s+/g, " ").slice(0, 220)}`);
    if (faltan.length || sobran.length) difiere = true;
  }
  if (difiere) throw new Error("El esquema nuevo no es idéntico al actual (arriba). No sigas hasta corregirlo.");
  console.log("Esquemas idénticos. Siguiente: datos.");
}

const huellas = (ref, tablas) => {
  const partes = tablas.map((t) => `'${t.replace(/'/g, "''")}', jsonb_build_object('n', (select count(*) from public.${ident(t)}), 'h', (select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) from public.${ident(t)} x))`);
  return consulta(ref, `select jsonb_build_object(${partes.join(", ")}) as r`)[0].r;
};

async function datos(destino, { reiniciar = false } = {}) {
  const tablas = tablasDe(ORIGEN);
  const enNuevo = tablasDe(destino);
  const faltan = tablas.filter((t) => !enNuevo.includes(t));
  if (faltan.length) throw new Error("Al proyecto nuevo le faltan tablas: " + faltan.join(", ") + ". Corre `esquema` y `comparar` primero.");
  // El proyecto nuevo debe estar vacío (salvo la empresa inicial, que sí viene del esquema).
  const previas = huellas(destino, tablas);
  const conDatos = tablas.filter((t) => t !== "empresas" && previas[t].n > 0);
  if (conDatos.length && !reiniciar) throw new Error("El proyecto nuevo ya tiene datos en: " + conDatos.join(", ") + ". Si es una copia anterior, repite con --reiniciar.");

  console.log(`Leyendo ${tablas.length} tablas del proyecto actual…`);
  const lecturas = tablas.map((t) => `'${t.replace(/'/g, "''")}', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.${ident(t)} x)`);
  const todo = consulta(ORIGEN, `select jsonb_build_object(${lecturas.join(", ")}) as r`)[0].r;

  const lotes = []; let actual = []; let peso = 0;
  const cerrar = () => { if (actual.length) lotes.push(actual); actual = []; peso = 0; };
  for (const t of tablas) {
    const filas = todo[t];
    if (!filas.length) continue;
    const TOPE = t === "kv_store" ? 60 : 1500; // filas por sentencia
    for (let i = 0; i < filas.length; i += TOPE) {
      const json = JSON.stringify(filas.slice(i, i + TOPE));
      if (peso + json.length > 2_500_000) cerrar();
      actual.push(`insert into public.${ident(t)} select * from jsonb_populate_recordset(null::public.${ident(t)}, ${entreComillas(json)}::jsonb);`);
      peso += json.length;
    }
  }
  cerrar();

  // Sin comprobar las claves foráneas fila a fila (el orden de las tablas no importa): se revisa todo al final comparando huellas.
  const vaciar = `set session_replication_role = replica;${SALTO}truncate ${tablas.map((t) => "public." + ident(t)).join(", ")} cascade;`;
  consulta(destino, vaciar, { escribir: true });
  console.log(`Escribiendo en ${destino} (${lotes.length} lote(s))…`);
  let n = 0;
  for (const l of lotes) { consulta(destino, `set session_replication_role = replica;${SALTO}${l.join(SALTO)}`, { escribir: true }); console.log(`  lote ${++n}/${lotes.length} ok`); }

  const secuencias = consulta(ORIGEN, "select sequencename as s, last_value as v from pg_sequences where schemaname = 'public' and last_value is not null");
  if (secuencias.length) consulta(destino, secuencias.map((q) => `select setval('public.${String(q.s).replace(/'/g, "''")}', ${Number(q.v)});`).join(SALTO), { escribir: true });

  const a = huellas(ORIGEN, tablas); const b = huellas(destino, tablas);
  const mal = diferencias(a, b);
  for (const t of tablas) console.log(`  ${t}: ${a[t].n} → ${b[t].n} ${mal.includes(t) ? "✗ DIFIERE" : "✓"}`);
  if (mal.length) throw new Error("Estas tablas no quedaron idénticas: " + mal.join(", "));
  console.log(`Datos idénticos en ${tablas.length} tablas (filas y huella). Siguiente: almacen.`);
}

async function almacen(destino) {
  const o = claves(ORIGEN); const d = claves(destino);
  const lista = "select name, metadata->>'eTag' as e, metadata->>'size' as s from storage.objects where bucket_id = 'archivos' order by name";
  const enOrigen = consulta(ORIGEN, lista);
  const yaEstan = new Map(consulta(destino, lista).map((x) => [x.name, `${x.e}|${x.s}`]));
  // Solo se copia lo que falta o cambió (misma huella y tamaño = ya está): el corte final repite este paso en pocos minutos.
  const objetos = enOrigen.filter((x) => yaEstan.get(x.name) !== `${x.e}|${x.s}`).map((x) => x.name);
  console.log(`Archivos en el actual: ${enOrigen.length} · ya idénticos en el nuevo: ${enOrigen.length - objetos.length} · por copiar: ${objetos.length}`);
  const cab = (k, extra = {}) => ({ Authorization: `Bearer ${k.servicio}`, apikey: k.servicio, ...extra });
  const ruta = (p) => p.split("/").map(encodeURIComponent).join("/");
  const sha = (buf) => createHash("sha256").update(buf).digest("hex");
  let ok = 0; const mal = [];
  for (const p of objetos) {
    try {
      const g = await fetch(`${o.url}/storage/v1/object/archivos/${ruta(p)}`, { headers: cab(o) });
      if (!g.ok) throw new Error(`lectura ${g.status}`);
      const bytes = Buffer.from(await g.arrayBuffer());
      const tipo = g.headers.get("content-type") || "application/octet-stream";
      const s = await fetch(`${d.url}/storage/v1/object/archivos/${ruta(p)}`, { method: "POST", headers: cab(d, { "content-type": tipo, "x-upsert": "true" }), body: bytes });
      if (!s.ok) throw new Error(`escritura ${s.status}`);
      const v = await fetch(`${d.url}/storage/v1/object/archivos/${ruta(p)}`, { headers: cab(d) });
      if (!v.ok || sha(Buffer.from(await v.arrayBuffer())) !== sha(bytes)) throw new Error("la huella no coincide");
      ok++;
    } catch (e) { mal.push(`${p}: ${e.message}`); }
    if (ok % 50 === 0 && ok) console.log(`  ${ok}/${objetos.length}`);
  }
  const despues = new Map(consulta(destino, lista).map((x) => [x.name, `${x.e}|${x.s}`]));
  const distintos = enOrigen.filter((x) => despues.get(x.name) !== `${x.e}|${x.s}`).length;
  console.log(`Archivos copiados y verificados: ${ok}/${objetos.length} · diferencias finales: ${distintos}`);
  if (mal.length || distintos) { for (const m of mal.slice(0, 10)) console.log("  ✗ " + m); throw new Error("Hay archivos que no se copiaron bien."); }
  console.log("Almacén idéntico. Siguiente: tareas.");
}

async function tareas(destino) {
  const trabajos = consulta(ORIGEN, "select jobname, schedule, command from cron.job where jobname is not null order by jobid");
  if (!trabajos.length) return console.log("No hay tareas programadas.");
  for (const t of trabajos) {
    const q = (s) => entreComillas(String(s));
    consulta(destino, `select cron.schedule(${q(t.jobname)}, ${q(t.schedule)}, ${q(t.command)});`, { escribir: true });
    // Queda DESACTIVADA hasta el corte: mientras la función use la base anterior, la tarea de esa base es la que debe correr.
    consulta(destino, `select cron.alter_job((select jobid from cron.job where jobname = ${q(t.jobname)}), active := false);`, { escribir: true });
    console.log(`  tarea «${t.jobname}» (${t.schedule}) copiada y desactivada hasta el corte`);
  }
  console.log("Tareas copiadas. Siguen llamando a la misma dirección de la función, que no cambia.");
}

async function main() {
  const [paso, destinoArg, ...resto] = process.argv.slice(2);
  const reiniciar = resto.includes("--reiniciar");
  switch (paso) {
    case "esquema": return esquema(validarDestino(destinoArg));
    case "comparar": return comparar(validarDestino(destinoArg));
    case "datos": return datos(validarDestino(destinoArg), { reiniciar });
    case "almacen": return almacen(validarDestino(destinoArg));
    case "tareas": return tareas(validarDestino(destinoArg));
    case "congelar": secretos(ORIGEN, { CONGELADO: "1" }); return console.log("Modo mantenimiento ACTIVADO: el sistema responde 503.");
    case "cortar": {
      const d = claves(validarDestino(destinoArg));
      secretos(ORIGEN, { DB_URL: d.url, DB_SERVICE_KEY: d.servicio }, ["CONGELADO"]);
      consulta(destinoArg, "select cron.alter_job(jobid, active := true) from cron.job;", { escribir: true });
      return console.log(`La función ahora usa la base de ${destinoArg} y el modo mantenimiento se quitó.`);
    }
    case "volver": secretos(ORIGEN, {}, ["DB_URL", "DB_SERVICE_KEY", "CONGELADO"]); return console.log("La función volvió a la base anterior.");
    case "latido":
      consulta(ORIGEN, "select cron.unschedule('alertas-leads') where exists (select 1 from cron.job where jobname = 'alertas-leads'); select cron.schedule('latido', '0 12 * * *', 'select 1');", { escribir: true });
      return console.log("Base anterior: tarea de alertas quitada y latido diario creado (la mantiene activa como respaldo).");
    default: throw new Error("Pasos: esquema · comparar · datos · almacen · tareas · congelar · cortar · volver · latido (y la referencia del proyecto nuevo).");
  }
}

if (/migrar-base\.mjs$/.test(process.argv[1] || "")) {
  main().catch((e) => { console.error("\n" + e.message); process.exit(1); });
}
