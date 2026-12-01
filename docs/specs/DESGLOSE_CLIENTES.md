# Desglose en tareas: clientes

**Propuesta aprobada:** [`SPEC_CLIENTES.md`](SPEC_CLIENTES.md), aprobada por el usuario el 2026-12-01 (ciudad por departamento y municipio DANE; menú dentro de "Maestros"; correo opcional; envío de correo como deuda técnica).
**Clasificación:** CRUD complejo (clientes con direcciones) + dos catálogos de semilla (tipos de documento; departamentos y municipios). Primer módulo del área `partners/` (registrada en DEC-039).

## Datos fijados (todas las tareas los usan; nadie los cambia)

### Permisos y página

| `per_id` | `per_key` | `per_name` |
| --- | --- | --- |
| 200 | `partners.customers.view` | Ver clientes |
| 201 | `partners.customers.create` | Crear clientes |
| 202 | `partners.customers.edit` | Editar clientes |
| 203 | `partners.customers.delete` | Eliminar clientes |
| 204 | `partners.customers.changeStatus` | Activar o desactivar clientes |
| 205 | `partners.customers.export` | Exportar clientes |

Página: `(200, 100, 'Clientes', '/partners/customers', 'Storefront', 8, 'item')`, visible con el permiso 200. Todos los permisos al Administrador (`pro_id` 1); `view` (200) a los demás perfiles no eliminados.

### Mensajes

| Clave | Texto |
| --- | --- |
| No encontrado | "No se encontró el cliente." |
| Documento repetido (409, también `uq_customers_document_active`) | "Ya existe un cliente con ese tipo y número de documento." |
| Tipo inexistente | "El tipo de documento no existe." |
| Número inválido NIT/CC | "El número de documento solo admite dígitos." |
| Número inválido CE/PA | "El número de documento admite letras y números." |
| Sin direcciones | "El cliente necesita al menos una dirección de entrega." |
| Dos principales | "Solo una dirección puede ser la principal." |
| Dirección ajena | "Una de las direcciones no pertenece al cliente." |
| Municipio inexistente | "El municipio no existe." |
| Creado / actualizado / eliminado | "Cliente creado." / "Cliente actualizado." / "Cliente eliminado." |
| Estado | "Cliente activado." / "Cliente desactivado." / "El cliente ya tenía ese estado." |

### Bloqueo y bitácora

`LOCK_ORDER`: `CLIENTE` antes de `PRODUCTO`; `LOCKABLE.CLIENTE = { table: "tbl_customers", idColumn: "cus_id" }`. `AUDIT_ENTITIES.CUSTOMER = "CLIENTE"`.

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migraciones 0016–0020, aplicar y `db pull` | — | BD |
| 2 | Constantes, seed, bloqueo, bitácora y guardianes | 1 | Servidor |
| 3 | Reglas puras (`customersTerms.js`) con tests | 2 | Servidor |
| 4 | Service, validación, controller, rutas, uniques y tests | 3 | Servidor |
| 5 | API del cliente, pantalla, diálogo y ruta | 4 | Cliente |
| 6 | Documentación | 5 | Docs |

---

## Tarea 1 — Crear las migraciones de clientes

| | |
| --- | --- |
| **Objetivo** | Existen las tablas de la spec con sus semillas, aplicadas en la BD de desarrollo, y `schema.prisma` las refleja |
| **Archivos** | `database/migrations/0016_create_identity_document_types.sql`, `0017_create_departments_municipalities.sql`, `0018_create_customers.sql`, `0019_create_customer_addresses.sql`, `0020_seed_customer_pages_permissions.sql`; `server/prisma/schema.prisma` (por `db pull`) |
| **Copiar la forma de** | `0004` (semilla), `0011` (tabla con autoría e idempotencia), `0012` (hija), `0015` (páginas y permisos) |
| **Reglas** | [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md), [`database/migrations/README.md`](../../database/migrations/README.md) |
| **Datos** | Columnas y semillas: spec, secciones "Tipos de documento", "Departamentos y municipios", "Clientes", "Direcciones". Índices: `uq_identity_document_types_key`, `uq_departments_code`, `uq_municipalities_code`, `uq_customers_document_active`, `uq_customers_idempotency_key`, `idx_customers_status_name (sta_id, cus_business_name)`, `idx_municipalities_department (dep_id, mun_name)`, `idx_customer_addresses_customer (cus_id, cad_order)`. CHECK: `ck_customers_person_type` (`NATURAL`/`LEGAL`), `ck_customer_addresses_flags`. `cus_person_type` es varchar(10) con CHECK (como `prd_usage`), no enum. 0017 se genera desde `docs/info/carga/divipola.csv` (nombres con comillas simples escapadas) |

**Pasos:** escribir las migraciones → `npm run db:setup` en `server/` → `npx prisma db pull` y `npx prisma generate` → renombrar las relaciones de autoría de `tbl_customers` (`created_by_user`, `updated_by_user`, `deleted_by_user`; inversas `tbl_customers_created/_updated/_deleted`).

**Aceptación:** `SELECT COUNT(*)` da 4 tipos, 33 departamentos, 1.122 municipios; el `UNIQUE` del documento rechaza un repetido activo y acepta uno contra eliminado.

---

## Tarea 2 — Constantes, seed, bloqueo y bitácora

| | |
| --- | --- |
| **Archivos** | `server/src/common/constants/identityDocumentTypes.constants.js` (nuevo), `permissions.constants.js`, `server/prisma/seed.js`, `common/services/transaction.service.js`, `common/services/audit.service.js`, `test/common/constants/catalogs.test.js`, `engineering/adr/0004-integridad-transaccional.md` (orden vigente) |
| **Copiar la forma de** | `productTypes.constants.js`, y su bloque en `seed.js` y `catalogs.test.js` |
| **Datos** | `IDENTITY_DOCUMENT_TYPES = { NIT: (1,'NIT','NIT','31',true,true), CC: (2,'CC','Cédula de ciudadanía','13',false,false), CE: (3,'CE','Cédula de extranjería','22',false,false), PA: (4,'PA','Pasaporte','41',false,false) }` con campos `id, key, name, dianCode, usesCheckDigit, allowsLegalPerson`; `identityDocumentTypeById`, `identityDocumentTypeRow`. `PERMISSIONS.partners.customers = { view: 200, …, export: 205 }` |

**Aceptación:** el guardián compara tipos, permisos y página contra las migraciones; otro test cuenta 33 departamentos y 1.122 municipios en 0017 y que cada `mun_code` empiece por el `dep_code` de su `dep_id`.

---

## Tarea 3 — Reglas puras del cliente

| | |
| --- | --- |
| **Archivos** | `server/src/modules/partners/customers/customersTerms.js`, `server/test/modules/partners/customers/customersTerms.test.js` |
| **Copiar la forma de** | `admin/products/productsTerms.js` y su test |
| **Datos** | `checkDigit(number)` (algoritmo de la spec; casos 800197268→4, 890900608→9, 85469217→4); `cleanDocument(type, raw)` (quita puntos, guiones y espacios; mayúsculas; NIT/CC solo dígitos, CE/PA alfanumérico); `resolveCustomer(input)` → `{ data, addresses }`: tipo existente, DV si el tipo lo usa, `NATURAL` forzado, razón social en mayúsculas, direcciones con al menos una y una sola principal (una sola → principal), `cad_order` por posición; `formatDocument(row)` → `900.123.456-7` (NIT) o el número tal cual; `PERSON_TYPES`, `PERSON_TYPE_NAMES = { NATURAL: 'Natural', LEGAL: 'Jurídica' }`; mensajes de la tabla de arriba |

---

## Tarea 4 — Service, validación, controller y rutas

| | |
| --- | --- |
| **Archivos** | `server/src/modules/partners/customers/customers.{service,validation,controller,routes,uniques}.js`; `main.routes.js` (`/partners/customers`); `main.uniques.js`; `server/test/modules/partners/customers/customers.service.test.js` |
| **Copiar la forma de** | `admin/products/*` (rutas, idempotencia, `withLockedTransaction`, export, `describeFilters`) |
| **Reglas** | [`ENDPOINT_STANDARD`](../../engineering/standards/ENDPOINT_STANDARD.md), DEC-016, DEC-018, DEC-020, DEC-027, DEC-036 |
| **Datos** | Rutas y permisos: spec, sección "API". Orden: `businessName` (defecto), `document`, `updatedAt`, `status`. Las direcciones se sincronizan por `cadId`: actualizar las que vienen con id del cliente, crear las nuevas, borrar las ausentes; un `cadId` que no es del cliente → 400. Bitácora con `addresses` como texto `"Principal: CRA 1 # 2-3, MEDELLÍN"` unidas con " \| ". Uniques: `messages.uq_customers_document_active`; `internal`: `uq_customers_idempotency_key`, `uq_identity_document_types_key`, `uq_departments_code`, `uq_municipalities_code` |

**Aceptación:** los casos de prueba de la spec pasan con mocks de Prisma; lint y tests en verde.

---

## Tarea 5 — Pantalla de clientes

| | |
| --- | --- |
| **Archivos** | `client/src/api/requests/customersApi.js`, `client/src/views/partners/customers/CustomerPage.jsx`, `client/src/views/partners/customers/components/CustomerDialog.jsx`, `client/src/routes/MainRoutes.jsx` |
| **Copiar la forma de** | `views/admin/products/ProductPage.jsx` y `components/ProductDialog.jsx`, `api/requests/productsApi.js` |
| **Reglas** | [`FRONTEND_STANDARD`](../../engineering/standards/FRONTEND_STANDARD.md), [`DESIGN_SYSTEM`](../../engineering/standards/DESIGN_SYSTEM.md) |
| **Datos** | Ruta `partners/customers` con `guarded('partners.customers.view', …)` y título "Clientes". Secciones e interacción del diálogo: spec, "Pantalla". El DV en vivo usa una copia del algoritmo en el cliente solo para mostrar |

**Aceptación:** `npm run lint` y `npm run build` en verde; crear, editar (agregar, quitar y cambiar la principal), filtrar, exportar y desactivar funcionan en vivo.

---

## Tarea 6 — Documentación

`engineering/PROJECT_STATE.md` (módulo y tests), `database/migrations/README.md` (invariantes nuevas INV-D13…), `docs/info/ANALISIS_CUENTA_COBRO.md` (solicitante y dirección principal salen del cliente), `engineering/standards/MODULE_STANDARD.md` o `CRUD_STANDARD.md` si registran módulos de referencia por área.

**Si una ficha no alcanza:** parar y reportar qué falta. No decidir nombres, permisos ni reglas que la ficha no da.
