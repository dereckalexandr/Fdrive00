-- Pista · Código de automotora para ingresar: 6 dígitos aleatorios, único por empresa (reemplaza escribir el nombre «drivefuturo»).
-- Se pega UNA vez en Supabase > SQL Editor > Run, ANTES de desplegar la función. Es repetible y solo aditivo.
-- El «código» de texto (drivefuturo…) se queda: lo usan el sitio público (/a/<código>) y los webhooks. El de 6 dígitos es solo para ingresar.

alter table empresas add column if not exists codigo_ingreso text;

-- Asigna uno a cada empresa que no tenga (aleatorio, sin ceros a la izquierda y sin repetirse).
do $$
declare e record; c text;
begin
  for e in select id from empresas where codigo_ingreso is null loop
    loop
      c := ((('x' || substr(md5(gen_random_uuid()::text), 1, 8))::bit(32)::bigint % 900000) + 100000)::text;
      exit when not exists (select 1 from empresas where codigo_ingreso = c);
    end loop;
    update empresas set codigo_ingreso = c where id = e.id;
  end loop;
end $$;

create unique index if not exists empresas_codigo_ingreso_unico on empresas (codigo_ingreso);
do $$ begin
  alter table empresas add constraint empresas_codigo_ingreso_formato check (codigo_ingreso ~ '^[1-9][0-9]{5}$');
exception when duplicate_object then null; end $$;

-- Aquí ves el código de cada automotora (anótalo y entrégalo a su equipo):
select codigo, nombre, codigo_ingreso from empresas order by creado_en;
