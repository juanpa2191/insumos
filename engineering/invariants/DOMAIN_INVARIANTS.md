# Invariantes de dominio

> Plantilla. Se llena con las reglas del negocio que salen de los ADR del dominio. Sugerencia de IDs: `I1`, `I2`… para las de saldo y estructura del núcleo, `DOM-NN` para las demás.

| ID | Invariante | Estado | Mecanismo | Fuente |
| --- | --- | --- | --- | --- |
| I1 | *Ejemplo de saldo:* lo consumido de un saldo nunca supera lo disponible | PROPUESTA | Bloqueo del padre + revalidación al registrar y al aprobar; conciliación diaria | ADR-NNNN |
| I2 | *Ejemplo de estructura:* exactamente un registro inicial por padre | PROPUESTA | `UNIQUE` sobre columna generada | ADR-NNNN |
| I3 | *Ejemplo de implicación:* aprobado ⇔ tiene fecha de aprobación | PROPUESTA | `CHECK` | ADR-NNNN |

Borrar los ejemplos al registrar la primera invariante real. Las de estructura se listan además en `database/migrations/README.md` con la migración que las declara y se comprueban con el script de verificación de invariantes.
