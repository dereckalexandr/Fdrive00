-- Fase 2 multiempresa, paso B: quitar las claves únicas GLOBALES para que dos automotoras puedan repetir RUT, patente, nombre de local
-- o teléfono. Es necesario ANTES de dar de alta la segunda empresa (sin él, el alta responde «falta el paso B»). Requiere el paso A
-- y el servidor con «conEmpresa» ya desplegado. Antes: respaldo (`node scripts/respaldo.mjs`). Repetible; no borra datos.

do $paso_b$
declare
  r record;
begin
  -- La identidad de estas filas pasa de (clave) a (empresa_id, clave): se promueve el índice único del paso A.
  for r in select * from (values
      ('kv_store', 'kv_store_empresa_key_uidx'),
      ('roles_permisos', 'roles_permisos_empresa_rol_uidx'),
      ('config_negocio', 'config_negocio_empresa_clave_uidx'),
      ('fin_saldos', 'fin_saldos_empresa_clave_uidx')) as t(tabla, indice)
  loop
    if not exists (select 1 from pg_constraint where conrelid = r.tabla::regclass and contype = 'p' and conname = r.indice) then
      execute format('alter table %I drop constraint if exists %I', r.tabla, r.tabla || '_pkey');
      execute format('alter table %I add constraint %I primary key using index %I', r.tabla, r.indice, r.indice);
    end if;
  end loop;
end
$paso_b$;

alter table usuarios          drop constraint if exists usuarios_rut_key;
drop index  if exists locales_nombre_unico;
drop index  if exists vehiculos_patente_activa;
alter table wa_conversaciones drop constraint if exists wa_conversaciones_telefono_key;
