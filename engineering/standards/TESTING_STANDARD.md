# Estándar de tests

## Servidor

Jest en ESM puro (`node --experimental-vm-modules node_modules/jest/bin/jest.js`). `cd server && npm test`. `jest.config.js` fija `roots: ["<rootDir>/test"]`.

### Reglas

1. **Carpeta espejo:** `server/test/` replica `server/src/`. El test de `src/modules/x/x.service.js` es `test/modules/x/x.service.test.js`. Nunca un `.test.js` dentro de `src/`. Las rutas del test (mocks e import) apuntan a `src/`.
2. **Unitarios con mocks**, sin BD real. Se mockea con `jest.unstable_mockModule(...)` **antes** del `await import(...)` del archivo bajo prueba (`jest.mock` no funciona en ESM: no hay hoisting).
3. **Transacciones:** el mock de Prisma incluye `...transactionRawMocks()` de `test/helpers/transaction.mock.js` (simula el `SET` y el `FOR UPDATE`), y el mock de `$transaction` pasa una copia del mock (`fn({ ...prismaMock })`), no el mismo objeto.
4. **Mínimo por endpoint nuevo:** caso feliz, error de negocio y el caso de seguridad que aplique (p. ej. "ignora el id ajeno del body").
5. **Mínimo por CRUD:** lo que lista [`CRUD_STANDARD`](CRUD_STANDARD.md), paso 6.
6. **Mínimo por workflow:** lo que lista [`WORKFLOW_STANDARD`](WORKFLOW_STANDARD.md), "Verificación".
7. **Un bug se corrige con un test que lo reproduce primero.**
8. **Nunca** se desactiva, se salta ni se debilita un test para que pase. Si el test está mal, se corrige explicando por qué.
9. **Los errores del driver se prueban con su forma real**: los fixtures de errores de BD (`test/helpers/dbErrors.fixtures.js`) son las formas capturadas contra MySQL, no las documentadas ([DEC-015](../decisiones/DEC-015-reintento-interbloqueo.md)).

### Tests guardianes

Tests que recorren el código y fallan si alguien rompe una regla de arquitectura. No se tocan para dejar pasar una excepción; una excepción legítima va en su lista `ALLOWED` con el motivo. Los listos para copiar están en [`../tooling/`](../tooling/README.md).

| Guardián | Qué impide |
| --- | --- |
| Arquitectura de transacciones (`transaction.service.test.js`) | Importar mysql2, usar `executeQuery`/`getConnection` o llamar a `prisma.$transaction` fuera de la utilidad |
| `importCase.guard.test.js` | Imports con mayúsculas distintas del archivo real, y archivos registrados en git con otras mayúsculas ([DEC-031](../decisiones/DEC-031-mayusculas-nombres-archivo.md)) |
| `floatingPoint.guard.test.js` | `parseFloat`, `toNumber`, `Number`/`Math` sobre importes, y redondeo fuera de `money.utils.js` ([DEC-024](../decisiones/DEC-024-aritmetica-monetaria.md)) |
| `decisionReferences.guard.test.js` | Que el código cite una ficha DEC inexistente, retirada o reemplazada sin citar la nueva |
| Constantes contra migraciones | Que `permissions.constants.js`, `status.constants.js` y los `UNIQUE` declarados por los módulos (`main.uniques.js`) no coincidan con las migraciones y el seed |
| Alcance (si aplica) | Que un controller de un área con alcance olvide pasar el alcance al service |

### Lo que los unitarios no cubren

La concurrencia real, los códigos que devuelve el adapter de MySQL y las migraciones se verifican **en vivo** contra la BD de desarrollo, y el reporte dice cómo se probó. Las invariantes declaradas en el esquema tienen su script de verificación ([`DATABASE_STANDARD`](DATABASE_STANDARD.md)). Supertest puede usarse para tests de integración; si se agregan, van en `test/integration/` contra una BD descartable.

## Cliente

Si no hay runner de tests, la verificación es `npm run lint`, `npm run build` y prueba manual, y queda registrado en la deuda. Si se configura (Vitest + Testing Library es lo natural con Vite), se documenta aquí.
