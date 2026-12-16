-- Fase 3: cuánto ocupa en Storage la carpeta de una empresa (para el límite de almacenamiento del plan). Repetible; no toca datos.
create or replace function bytes_de_carpeta(p_carpeta text) returns bigint
language sql stable security definer set search_path = public, storage as $$
  select coalesce(sum((metadata ->> 'size')::bigint), 0)::bigint
  from storage.objects
  where bucket_id = 'archivos' and starts_with(name, p_carpeta || '/')
$$;

-- Solo el servidor puede medir.
revoke all on function bytes_de_carpeta(text) from public, anon, authenticated;
grant execute on function bytes_de_carpeta(text) to service_role;
