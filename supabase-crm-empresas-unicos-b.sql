-- Fase 2 multiempresa, paso B: quitar las claves únicas GLOBALES para que dos automotoras puedan repetir RUT, patente, nombre de local
-- o teléfono. NO ejecutar hasta que (1) el paso A esté aplicado, (2) el servidor con «conEmpresa» esté desplegado y (3) vaya a darse de
-- alta la segunda empresa. Antes: respaldo (`node scripts/respaldo.mjs`). Es repetible; las claves por empresa del paso A las reemplazan.

alter table kv_store          drop constraint if exists kv_store_pkey;
alter table roles_permisos    drop constraint if exists roles_permisos_pkey;
alter table config_negocio    drop constraint if exists config_negocio_pkey;
alter table fin_saldos        drop constraint if exists fin_saldos_pkey;
alter table usuarios          drop constraint if exists usuarios_rut_key;
drop index  if exists locales_nombre_unico;
drop index  if exists vehiculos_patente_activa;
alter table wa_conversaciones drop constraint if exists wa_conversaciones_telefono_key;

-- Sin clave primaria, la identidad de estas filas pasa a ser (empresa_id, clave): se promueve el índice único.
alter table kv_store          add primary key using index kv_store_empresa_key_uidx;
alter table roles_permisos    add primary key using index roles_permisos_empresa_rol_uidx;
alter table config_negocio    add primary key using index config_negocio_empresa_clave_uidx;
alter table fin_saldos        add primary key using index fin_saldos_empresa_clave_uidx;
