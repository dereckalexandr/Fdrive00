-- Fase 2 multiempresa, paso A (solo aditivo y repetible): claves únicas POR EMPRESA.
-- Las claves únicas globales actuales (kv_store.key, usuarios.rut, etc.) se mantienen hasta el paso B, que se corre al dar de alta
-- la segunda automotora (ver supabase-crm-empresas-unicos-b.sql). Con una sola empresa los dos juegos de claves son equivalentes.
-- El servidor nuevo usa estas claves en los «upsert» (onConflict: empresa_id,key); por eso este archivo se ejecuta ANTES de desplegar.

create unique index if not exists kv_store_empresa_key_uidx        on kv_store (empresa_id, key);
create unique index if not exists roles_permisos_empresa_rol_uidx  on roles_permisos (empresa_id, rol);
create unique index if not exists config_negocio_empresa_clave_uidx on config_negocio (empresa_id, clave);
create unique index if not exists fin_saldos_empresa_clave_uidx    on fin_saldos (empresa_id, clave);

create unique index if not exists usuarios_empresa_rut_uidx        on usuarios (empresa_id, rut);
create unique index if not exists locales_empresa_nombre_uidx      on locales (empresa_id, lower(nombre));
create unique index if not exists vehiculos_empresa_patente_activa on vehiculos (empresa_id, patente) where activo;
create unique index if not exists wa_conversaciones_empresa_tel_uidx on wa_conversaciones (empresa_id, telefono);
