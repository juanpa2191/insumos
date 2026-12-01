# Decisiones de arquitectura (ADR)

Un ADR explica una decisión de arquitectura con su contexto, alternativas y consecuencias. Plantilla: [`../templates/ADR_TEMPLATE.md`](../templates/ADR_TEMPLATE.md).

## Cuándo se escribe uno

Cuando la decisión afecta la arquitectura o varios módulos, crea una convención, introduce una dependencia, cambia un patrón, afecta seguridad o datos, o es difícil de revertir. Una regla puntual ya implementada va como ficha DEC ([`../decisiones/`](../decisiones/README.md)), enlazada al ADR del que sale.

## Reglas

- Archivo `NNNN-nombre.md` con el siguiente número libre; el número no se reutiliza.
- Un ADR aceptado no se reescribe para cambiar la decisión: se escribe uno nuevo que lo reemplaza, y el viejo pasa a `Reemplazado por ADR-XXXX`. Las aclaraciones menores se anotan con fecha dentro del ADR, enlazando la ficha DEC que las implementa.
- Cada ADR separa **estado actual** (verificado en el código) de **arquitectura objetivo**, y nombra la brecha.
- Lo que no se pudo determinar se marca "pendiente de validación", nunca se inventa.
- Un ADR de módulo con operaciones críticas agrega las secciones *Concurrencia*, *Fuente de verdad* e *Inmutabilidad*.

## ADR base de la plantilla

Transversales, aplican a cualquier dominio. Al adoptar, se aceptan o se reemplazan con un ADR propio.

| ADR | Tema | Estado |
| --- | --- | --- |
| [0001](0001-seguridad-autenticacion.md) | Seguridad y autenticación: JWT corto + sesión en BD, refresh rotado, recuperación, bloqueo de login | Aceptado (base). Abierto: MFA |
| [0002](0002-auditoria-trazabilidad.md) | Auditoría: columnas de autoría con FK, eliminación lógica con evidencia, bitácora en la misma transacción | Aceptado (base) |
| [0003](0003-autorizacion-permisos.md) | Autorización: middleware declarativo, permiso efectivo en cada petición, sin superusuario en código | Aceptado (base) |
| [0004](0004-integridad-transaccional.md) | Integridad: utilidad única de transacción, bloqueo primero y en orden fijo, idempotencia, saldos validados | Aceptado (base), no negociable |

## ADR del dominio

Se numeran desde `0005`. Sugerencia de orden: un ADR por catálogo o módulo, y uno por cada operación crítica o regla de cálculo; los de integridad del dominio enlazan a 0004 y completan su catálogo de operaciones críticas.

| ADR | Tema | Estado |
| --- | --- | --- |
| | | |
