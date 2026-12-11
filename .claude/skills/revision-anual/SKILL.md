---
name: revision-anual
description: Revisión anual (enero) de los valores legales de Chile en las calculadoras y la nómina de Pista, y aviso de julio por el alza del aporte del empleador de agosto. Úsala en enero, desde diciembre, o cuando el usuario la pida.
---

# Revisión anual de valores legales

Estos valores cambian por ley y **no se actualizan solos** (solo UF, UTM y sueldo mínimo se leen automáticamente). La revisión **solo informa**: no se modifica nada hasta que el usuario lo pida.

## Cuándo
- **Enero** (o desde diciembre): ofrecerla en la primera respuesta de la sesión, antes de otra cosa.
- **Julio**: avisar que en agosto sube el aporte del empleador (reforma de pensiones; 3,5 % ago-2026→jul-2027, sube cada agosto hasta 8,5 %).

## Qué revisar (comparar el código con el valor vigente)
| Archivo | Qué contiene |
|---|---|
| `supabase/functions/api/calculadora-sueldo-core.js` | `PARAMETROS` (topes imponibles en UF, jornada semanal), `AFPS` (comisiones), `TRAMOS_IMPUESTO` |
| `src/calculadora-bhe.js` | `RETENCION_POR_ANIO` (retención de boletas de honorarios) |
| `supabase/functions/api/sueldo-minimo-core.js` | `SUELDO_MINIMO_RESPALDO` y las dos páginas fuente |
| `supabase/functions/api/nomina-core.js` | `TASAS_EMPLEADOR`: aporte reforma, cesantía empleador (2,4 % / 3 %), mutual (0,93 %) |

Fuentes: Superintendencia de Pensiones (comisiones AFP, topes), SII (tramos de impuesto, retención de honorarios), ley del sueldo mínimo vigente y Dirección del Trabajo (jornada: 40 horas desde abril 2028). Buscar en la web el valor actual; no responder de memoria.

## Pasos
1. Leer los valores actuales del código en los archivos de la tabla.
2. Buscar cada valor vigente y anotar la fuente.
3. Probar que las dos páginas del sueldo mínimo siguen respondiendo y que `extraerSueldoMinimo` entiende su texto (si no, el sistema cae al respaldo).
4. Entregar una **tabla de cambios**: valor, en el código, vigente, fuente, ¿cambia? Marcar lo dudoso.
5. Esperar el visto bueno. Si el usuario aprueba: editar los valores, ajustar las pruebas que los fijan (`tests/calculadora-*.test.mjs`, `tests/nomina*.test.mjs`), `npm test`, commit y push, y entregar el despliegue con la skill `desplegar`.
