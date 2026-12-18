# Pista (CRM para automotoras) — guía para Claude

El producto se llama **Pista**. Drive Futuro es la primera automotora cliente (plan Enterprise). Idioma de trabajo: **español** (código, mensajes y commits).

## Stack y lugares
- Interfaz: React + Vite + Tailwind en `src/` (desplegada en Vercel: CRM en https://app.pistacrm.com, landing en pistacrm.com).
- Servidor: una Edge Function de Supabase `api` en `supabase/functions/api/` (proyecto `lvcmstvcbbvltompunbr`). Patrón: lógica pura en `*-core.js` (se prueba sin red) y manejadores en `*.ts` (`index.ts` enruta).
- Base: Postgres de Supabase en São Paulo (proyecto `qwgtfjvevnmjdirgccyq`); la función `api` vive en el proyecto `lvcmstvcbbvltompunbr` y llega a la base por los secretos `DB_URL` y `DB_SERVICE_KEY` (quitarlos = volver a la base anterior, que queda de respaldo). Proyecto nuevo ⇒ dar permisos a `service_role` (`grant all on all tables in schema public to service_role` + default privileges). Cada cambio de esquema es un archivo `supabase-crm-*.sql` en la raíz, repetible (`if not exists`) y solo aditivo.
- Archivos pesados (fotos, documentos): van a Storage (`archivos-core.js`); en `kv_store` queda un marcador `@archivo:<ruta>`.

## Comandos
- Pruebas: `npm test` (node --test, ~40 s, hoy 992). Compilar: `npx vite build`. Demo local: `preview_start` con `demo` (puerto 5199).
- Respaldo de datos: `node scripts/respaldo.mjs`. Despliegue de la función: `node scripts/deploy-api.mjs` (ver la skill `desplegar`).

## Reglas del proyecto
- Al terminar cada cambio: pruebas + compilación, **commit y `git push origin main` sin preguntar**; el commit termina con la línea Co-Authored-By indicada por el sistema.
- **Tabla nueva ⇒ `empresa_id uuid not null references empresas(id)` + índice** (modelo multiempresa). `tests/empresas-esquema.test.mjs` falla si se olvida. Después de crear tabla o relación nueva, volver a ejecutar `supabase-crm-empresas-integridad.sql` (disparadores que impiden apuntar a datos de otra empresa; RLS activa sin políticas).
- **Acceso a la base por empresa (Fase 2)**: toda consulta del servidor pasa por `sb` de `index.ts`, un cliente acotado a la empresa de la sesión (`empresa-core.js`: filtra por `empresa_id`, fuerza `empresa_id` al escribir y usa `empresa_id,<clave>` en los `upsert`). **Nunca** crear otro `createClient` ni usar `sbBase` fuera de `index.ts` (hay una prueba que lo impide). La empresa sale de la sesión (`emp` en el token), nunca de la petición. Webhooks, formularios públicos y cron usan Drive Futuro hasta la Fase 4. Ingreso: código de empresa (opcional, por defecto `drivefuturo`) + RUT + clave. Claves únicas por empresa: `supabase-crm-empresas-unicos.sql` (paso A, ya) y `-unicos-b.sql` (paso B: quita las globales; solo al dar de alta la segunda empresa).
- **Planes (Fase 3)**: límites y módulos en `planes-core.js` (única fuente). Un alta nueva que ocupe cupo (local, usuario activo, vehículo activo, archivo) llama a `sinCupo`/`sinEspacio`; un módulo nuevo de pago se declara en `moduloDeOp`. El almacenamiento se mide con `bytes_de_carpeta` (`supabase-crm-planes.sql`).
- **Superadministrador (Fase 5)**: solo la cuenta maestra de la primera empresa (`empresas.*`, pestaña «Empresas»). Cada otra empresa tiene su propio administrador (`admin_auth` dentro de su alcance; entra con su código). Dentro de `empresas.ts` todo dato de una empresa se toca con `h.enEmpresa(id, …)`. **Integraciones de la plataforma** (correo, Google Calendar, WhatsApp, Ads, IA) se cortan para las demás con `esPlataforma()` / `modulosDe` hasta la Fase 4: una integración nueva con credenciales de entorno debe usar el mismo corte. Antes de crear la segunda empresa: `supabase-crm-empresas-unicos-b.sql`.
- **Marca por empresa**: ningún texto visible lleva «Drive Futuro» fijo (salvo el sitio público, que es de la primera empresa). Nombre y logo salen de `src/marca.js` (`useMarca`/`getMarca`, acción `marca` del servidor); los contratos reciben razón social y RUT desde el servidor. En el producto se dice «Pista».
- **Sitio público por empresa**: `/a/<código>` (`src/sitio-ruta.js`); los enlaces del sitio conservan ese prefijo. Es la única vez que la empresa llega en la petición (acción `public`, solo datos públicos y formularios). Toda memoria temporal del servidor con datos de una empresa va separada por `sb.empresaId`.
- **Credenciales por empresa (Fase 4)**: las integraciones leen con `envEmpresa("X")` (`conexiones-core.js`): la primera empresa usa los secretos del servidor y las demás solo lo que guardaron (cifrado en `empresa::conexiones`, llave derivada de `SESSION_SECRET`: si se cambia, hay que volver a escribirlas). Hoy WhatsApp; Ads, IA y calendario siguen cortados para las demás. **Correo**: todas envían con la cuenta de la plataforma (`RESEND_API_KEY`, `MAIL_FROM`) con remitente «<Automotora> vía Pista» (`remitenteEmpresa`); el nombre se carga en `cargarConexiones`. Webhook propio: `?whatsapp=1&empresa=<código>`.
- **Caché del cliente** (`src/cache-cliente.js`): una lectura nueva con nombre propio se agrega a `LECTURAS_NOMBRADAS` solo si NO escribe nada; las de WhatsApp/sistema/archivos son vivas y nunca se guardan. Cualquier cambio vacía la caché. Nunca llamar `setTimeout` como método de otro objeto.
- Cada ejecución del servidor paga latencia por consulta a la base (cruce de región): minimizar las rondas y usar `Promise.all` cuando las consultas son independientes.
- Secretos: nunca pedirlos ni mostrarlos en el chat. El usuario pega tokens y claves en su propia terminal. Se recomienda revocar el token al terminar.
- Windows: archivos con CRLF. Para ediciones masivas con scripts normalizar saltos de línea; cuidado con escapes en heredocs.

## Estado y pendientes
Los pendientes (plan de Supabase, migración a São Paulo, Fase 2 multiempresa, Meta, Google Ads, portales) viven en la memoria del proyecto; no duplicarlos aquí.
