# Desglose en tareas: proveedores

**Propuesta aprobada:** [`SPEC_PROVEEDORES.md`](SPEC_PROVEEDORES.md), aprobada por el usuario el 2026-12-01.
**Clasificación:** CRUD complejo sin hijos, más un refactor que mueve a un lugar común lo que clientes y proveedores comparten.

Los datos fijados (tabla, columnas, permisos 210-215, página 201, mensajes, rutas, `PROVEEDOR` en `LOCK_ORDER`) están en la spec. Ninguna tarea los cambia.

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migraciones `0021_create_suppliers.sql` y `0022_seed_supplier_pages_permissions.sql`; `db:setup`; `db pull`; renombrar la autoría (`created_by_user`…, `SupplierCreatedBy`…) | — | BD |
| 2 | `PERMISSIONS.partners.suppliers`, `seed.js` (página y permisos), `LOCK_ORDER`/`LOCKABLE` (`PROVEEDOR`), `AUDIT_ENTITIES.SUPPLIER`, `suppliers.uniques.js` registrado, ADR-0004 | 1 | Servidor |
| 3 | Refactor: `common/utils/identityDocument.utils.js` (con su test) y módulo `partners/references` (tipos, departamentos, municipios). Se quitan de `customers`. Los tests de clientes siguen en verde | 2 | Servidor |
| 4 | `partners/suppliers`: `suppliersTerms.js`, service, validación, controller, rutas y tests. Se copia la forma de `partners/customers`, sin direcciones | 3 | Servidor |
| 5 | Cliente web: `referencesApi.js`, `partnerOptions.js`, `components/MunicipalityFields.jsx` (los usa `CustomerDialog`), `suppliersApi.js`, `SupplierPage.jsx`, `SupplierDialog.jsx`, la ruta y el ícono `LocalShipping` | 4 | Cliente |
| 6 | Documentación de la spec, sección "Documentación a actualizar" | 5 | Docs |

**Verificación de cada tarea:** `cd server && npm run lint && npm test`, y en la 5 además `cd client && npm run lint && npm run build`. Al final, una prueba en vivo de la API: crear, duplicado, municipio inexistente, editar, exportar, desactivar, eliminar, y que clientes siga funcionando por las rutas nuevas de `references`.

**Si una ficha no alcanza:** parar y reportar qué falta.
