-- Fase 2 multiempresa: segunda barrera dentro de la base (repetible; no cambia ni borra datos).
--
-- El servidor entra con service_role, que ignora RLS; por eso la barrera útil son DISPARADORES:
--   · una fila no puede apuntar (local, cliente, lead, vehículo, usuario…) a una fila de OTRA empresa;
--   · una fila no puede cambiar de empresa.
-- Las relaciones se leen de las llaves foráneas que existan: al agregar tablas o columnas, volver a ejecutar este archivo.
-- Se usan disparadores y no llaves compuestas porque una segunda llave entre las mismas tablas vuelve ambiguas las consultas anidadas de la API.
-- RLS queda activa y sin políticas en todas las tablas: con las claves públicas (anon / authenticated) no se lee ni se escribe nada.

create or replace function verificar_misma_empresa() returns trigger language plpgsql set search_path = public as $misma$
declare
  i int := 0;
  col text;
  padre text;
  nuevo jsonb := to_jsonb(new);
  anterior jsonb;
  otra uuid;
begin
  if tg_op = 'UPDATE' then
    anterior := to_jsonb(old);
    if new.empresa_id is distinct from old.empresa_id then
      raise exception 'Una fila de % no puede cambiar de empresa', tg_table_name using errcode = '23514';
    end if;
  end if;
  -- Argumentos en pares: columna, tabla a la que apunta.
  while i < tg_nargs loop
    col := tg_argv[i];
    padre := tg_argv[i + 1];
    i := i + 2;
    if nuevo ->> col is null then continue; end if;
    if tg_op = 'UPDATE' and nuevo ->> col = anterior ->> col then continue; end if;
    execute format('select empresa_id from %I where id = %L', padre, nuevo ->> col) into otra;
    if otra is not null and otra <> new.empresa_id then
      raise exception '%.% apunta a una fila de % de otra empresa', tg_table_name, col, padre using errcode = '23514';
    end if;
  end loop;
  return new;
end
$misma$;

do $instalar$
declare
  t record;
  args text;
begin
  for t in
    select c.oid, c.relname
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'empresa_id' and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  loop
    select string_agg(format('%L, %L', h.attname, p.relname), ', ' order by h.attname) into args
    from pg_constraint k
    join pg_class p on p.oid = k.confrelid
    join pg_attribute h on h.attrelid = k.conrelid and h.attnum = k.conkey[1]
    join pg_attribute d on d.attrelid = k.confrelid and d.attnum = k.confkey[1] and d.attname = 'id'
    where k.contype = 'f' and k.conrelid = t.oid and array_length(k.conkey, 1) = 1
      and exists (select 1 from pg_attribute e where e.attrelid = p.oid and e.attname = 'empresa_id' and not e.attisdropped);
    execute format('create or replace trigger misma_empresa before insert or update on public.%I for each row execute function verificar_misma_empresa(%s)', t.relname, coalesce(args, ''));
  end loop;

  for t in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity loop
    execute format('alter table public.%I enable row level security', t.relname);
  end loop;
end
$instalar$;
