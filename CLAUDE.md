# Pista (CRM para automotoras) — guía para Claude

El producto se llama **Pista**. Drive Futuro es la primera automotora cliente (plan Enterprise). Idioma de trabajo: **español** (código, mensajes y commits).

## Stack y lugares
- Interfaz: React + Vite + Tailwind en `src/` (desplegada en Vercel: CRM en https://app.pistacrm.com, landing en pistacrm.com).
- Servidor: una Edge Function de Supabase `api` en `supabase/functions/api/` (proyecto `lvcmstvcbbvltompunbr`). Patrón: lógica pura en `*-core.js` (se prueba sin red) y manejadores en `*.ts` (`index.ts` enruta).
- Base: Postgres de Supabase en São Paulo (proyecto `qwgtfjvevnmjdirgccyq`); la función `api` vive en el proyecto `lvcmstvcbbvltompunbr` y llega a la base por los secretos `DB_URL` y `DB_SERVICE_KEY` (quitarlos = volver a la base anterior, que queda de respaldo). Proyecto nuevo ⇒ dar permisos a `service_role` (`grant all on all tables in schema public to service_role` + default privileges). Cada cambio de esquema es un archivo `supabase-crm-*.sql` en la raíz, repetible (`if not exists`) y solo aditivo.
- Archivos pesados (fotos, documentos): van a Storage (`archivos-core.js`); en `kv_store` queda un marcador `@archivo:<ruta>`.

## Comandos
- Pruebas: `npm test` (node --test, ~40 s, hoy 936). Compilar: `npx vite build`. Demo local: `preview_start` con `demo` (puerto 5199).
- Respaldo de datos: `node scripts/respaldo.mjs`. Despliegue de la función: `node scripts/deploy-api.mjs` (ver la skill `desplegar`).

## Reglas del proyecto
- Al terminar cada cambio: pruebas + compilación, **commit y `git push origin main` sin preguntar**; el commit termina con la línea Co-Authored-By indicada por el sistema.
- **Tabla nueva ⇒ `empresa_id uuid not null references empresas(id)` + índice** (modelo multiempresa). `tests/empresas-esquema.test.mjs` falla si se olvida. Las claves únicas por empresa y la seguridad por empresa son la Fase 2 (pendiente).
- **Caché del cliente** (`src/cache-cliente.js`): una lectura nueva con nombre propio se agrega a `LECTURAS_NOMBRADAS` solo si NO escribe nada; las de WhatsApp/sistema/archivos son vivas y nunca se guardan. Cualquier cambio vacía la caché. Nunca llamar `setTimeout` como método de otro objeto.
- Cada ejecución del servidor paga latencia por consulta a la base (cruce de región): minimizar las rondas y usar `Promise.all` cuando las consultas son independientes.
- Secretos: nunca pedirlos ni mostrarlos en el chat. El usuario pega tokens y claves en su propia terminal. Se recomienda revocar el token al terminar.
- Windows: archivos con CRLF. Para ediciones masivas con scripts normalizar saltos de línea; cuidado con escapes en heredocs.

## Estado y pendientes
Los pendientes (plan de Supabase, migración a São Paulo, Fase 2 multiempresa, Meta, Google Ads, portales) viven en la memoria del proyecto; no duplicarlos aquí.
