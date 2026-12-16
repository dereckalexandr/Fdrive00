---
name: tabla-nueva
description: Crea una tabla nueva en la base de Pista con el estándar multiempresa (empresa_id, índice, RLS, SQL repetible). Úsala siempre que haya que agregar una tabla o una columna de datos nueva.
---

# Tabla nueva en Pista

Todo dato pertenece a una automotora. Una tabla sin `empresa_id` mezclaría datos entre empresas, por eso `tests/empresas-esquema.test.mjs` falla si se olvida.

## Pasos
1. **Archivo SQL nuevo** en la raíz: `supabase-crm-<tema>.sql` (no editar los viejos salvo para corregirlos). Debe ser **repetible y solo aditivo**: `create table if not exists`, `add column if not exists`, `create index if not exists`; nunca `drop`, `truncate` ni `delete`.
2. **Plantilla**:
   ```sql
   -- Pista · <qué guarda y para qué>. Se pega UNA vez en Supabase > SQL Editor > Run. Es seguro volver a ejecutarlo.
   create table if not exists <tabla> (
     id uuid primary key default gen_random_uuid(),
     empresa_id uuid not null default 'df000000-0000-4000-8000-000000000001' references empresas(id),
     local_id uuid references locales(id) on delete cascade,
     -- columnas propias, con comentario de qué valores admite cada estado
     creado_en timestamptz not null default now(),
     actualizado_en timestamptz not null default now()
   );
   create index if not exists <tabla>_empresa_idx on <tabla> (empresa_id);
   create index if not exists <tabla>_local_idx on <tabla> (local_id, creado_en desc);
   alter table <tabla> enable row level security;  -- sin políticas: solo la función del servidor accede
   ```
   - El valor por defecto de `empresa_id` es Drive Futuro hasta que haya una segunda empresa (entonces se quita). Si hay una clave única, **inclúyela con `empresa_id`** (`unique (empresa_id, ...)`) para no tener que corregirla después.
   - Si la tabla es **dato público compartido** (como `patentes_consultadas`), agrégala a `GLOBALES` en `tests/empresas-esquema.test.mjs` y justifícalo en el SQL.
3. **Lógica**: reglas puras en `supabase/functions/api/<tema>-core.js`; manejadores en `<tema>.ts` y registro en `index.ts`. Las consultas van por `sb` (ya acotado a la empresa: no crees otro cliente). Después de crear la tabla o una relación nueva, vuelve a ejecutar `supabase-crm-empresas-integridad.sql` (incluye ese paso en el despliegue).
4. **Pruebas**: `tests/<tema>-api.test.mjs` con `tests/helpers/api-env.mjs` (base simulada). Si el cliente lee con una operación nueva y no escribe nada, agrégala a `LECTURAS_NOMBRADAS` en `src/cache-cliente.js`.
5. **Verificar**: `npm test` (incluye la guarda de `empresa_id`) y `npx vite build`.
6. **Entregar** con la skill `desplegar` (SQL completo en bloque, función, push). Migraciones grandes: pedir antes `node scripts/respaldo.mjs`.
