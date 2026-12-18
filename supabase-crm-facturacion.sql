-- Pista · Cobro de los planes Pro y Enterprise (suscripción mensual con tarjeta, pasarela Flow).
-- Se pega UNA vez en Supabase > SQL Editor > Run. Es repetible y solo aditivo.
-- «suscripciones»: una fila por automotora que contrató un plan de pago (la primera empresa no paga).
-- «cobros_suscripcion»: historial de cobros mensuales (un registro por factura de Flow).

create table if not exists suscripciones (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id),
  plan text not null check (plan in ('pro', 'enterprise')),                 -- plan contratado
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'activa', 'impaga', 'cancelando', 'cancelada')),
  correo text,                                                              -- correo con que se creó el cliente en Flow
  flow_customer_id text,
  flow_plan_id text,
  flow_subscription_id text,
  tarjeta_ok boolean not null default false,                                -- ya inscribió su tarjeta en Flow
  hasta timestamptz,                                                        -- el plan rige hasta esta fecha (fin del período pagado)
  proximo_cobro timestamptz,
  ultimo_error text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (empresa_id)
);
create index if not exists suscripciones_empresa_idx on suscripciones (empresa_id);
alter table suscripciones enable row level security;  -- sin políticas: solo la función del servidor accede

create table if not exists cobros_suscripcion (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id),
  flow_invoice_id text not null,
  monto_clp integer not null,                                               -- con IVA
  estado text not null check (estado in ('impago', 'pagado', 'anulado')),
  periodo_desde timestamptz,
  periodo_hasta timestamptz,
  intentos integer not null default 0,
  error text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (empresa_id, flow_invoice_id)
);
create index if not exists cobros_suscripcion_empresa_idx on cobros_suscripcion (empresa_id, creado_en desc);
alter table cobros_suscripcion enable row level security;

-- El servidor (service_role) debe poder leer y escribir estas tablas.
grant all on suscripciones, cobros_suscripcion to service_role;
