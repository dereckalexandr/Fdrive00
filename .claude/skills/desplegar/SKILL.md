---
name: desplegar
description: Entrega el paso a paso de despliegue de Pista (SQL, función de Supabase y push) en el formato que el usuario copia y pega. Úsala al terminar cualquier entrega que toque la base, la función `api` o el código.
---

# Desplegar Pista

El usuario ejecuta SQL, token y despliegue él mismo; tú preparas todo y le entregas los pasos listos para copiar.

## 1. Antes de entregar
1. `npm test` y `npx vite build` deben pasar. Si algo falla, dilo con la salida y no sigas.
2. Commit y `git push origin main` (siempre, sin preguntar). Informa el hash.
3. Decide qué hace falta según lo que cambió:
   - **Solo `src/`** → el push basta (Vercel publica solo).
   - **`supabase/functions/api/`** → hay que desplegar la función.
   - **Archivo `supabase-crm-*.sql` nuevo o cambiado** → hay que ejecutar el SQL; si es una migración grande, pedir antes `node scripts/respaldo.mjs`.

## 2. Formato de la respuesta (cada comando en su propio bloque)
Incluye solo los pasos que corresponden, en este orden:

1. **SQL**: link al editor https://supabase.com/dashboard/project/lvcmstvcbbvltompunbr/sql/new y luego el SQL **completo** en un bloque ```sql (aunque ya exista el archivo), para copiar y pulsar «Run».
2. **Función**: link https://supabase.com/dashboard/account/tokens para crear un token; luego, en bloques separados:
   ```powershell
   npx.cmd supabase login --token "PEGA_AQUI_TU_TOKEN"
   ```
   ```powershell
   node scripts/deploy-api.mjs
   ```
   El usuario pega su token en su terminal; tú nunca lo pides ni lo escribes. Recuérdale **revocar el token** al terminar.
3. **Push** (si aún no se hizo): ```powershell
   git push origin main
   ```

## 3. Después
- Si hubo SQL o función, ofrece verificar en https://app.pistacrm.com (pestaña Estado del Administrador) o leyendo el resultado del script.
- Cambios de esquema: confirmar que `tests/empresas-esquema.test.mjs` sigue pasando (tabla nueva con `empresa_id`).
