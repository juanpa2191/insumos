# Desglose en tareas: catálogo de productos y parámetros generales

**Propuesta aprobada:** [`SPEC_CATALOGO_PRODUCTOS.md`](SPEC_CATALOGO_PRODUCTOS.md), aprobada por el usuario el 2026-12-01, junto con las dependencias `exceljs` y `pdfkit`.
**Clasificación:** 6 CRUD simples (patrón maestro, que se construye aquí) + 1 CRUD complejo (productos) + catálogo de semilla (tipos) + parámetros generales.

## Datos fijados (todas las tareas los usan; nadie los cambia)

### Permisos (`per_id` · `per_key`)

Los módulos del dominio empiezan en 100 (`permissions.constants.js`); `app` usa 1-9.

| Módulo | view | create | edit | delete | changeStatus | export | Página |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `admin.products` | 100 | 101 | 102 | 103 | 104 | 105 | 101 |
| `admin.categories` | 110 | 111 | 112 | 113 | 114 | — | 102 |
| `admin.brands` | 120 | 121 | 122 | 123 | 124 | — | 103 |
| `admin.laboratories` | 130 | 131 | 132 | 133 | 134 | — | 104 |
| `admin.presentations` | 140 | 141 | 142 | 143 | 144 | — | 105 |
| `admin.pharmaceuticalForms` | 150 | 151 | 152 | 153 | 154 | — | 106 |
| `admin.administrationRoutes` | 160 | 161 | 162 | 163 | 164 | — | 107 |
| `app.settings` | 2 (view) | — | 3 (edit) | — | — | — | 3 |

Nombres (`per_name`): "Ver productos", "Crear productos", "Editar productos", "Eliminar productos", "Activar o desactivar productos", "Exportar productos"; igual para cada catálogo con su plural en minúscula ("Ver marcas"…); "Ver parámetros", "Editar parámetros".

### Páginas (`tbl_pages`)

| pag_id | Padre | Nombre | URL | Icono | Orden |
| --- | --- | --- | --- | --- | --- |
| 3 | 1 | Parámetros | `/app/settings` | `Settings` | 2 |
| 100 | — | Maestros | — | — | 10 (grupo) |
| 101 | 100 | Productos | `/admin/products` | `Inventory2` | 1 |
| 102 | 100 | Categorías | `/admin/categories` | `Category` | 2 |
| 103 | 100 | Marcas | `/admin/brands` | `LocalOffer` | 3 |
| 104 | 100 | Laboratorios | `/admin/laboratories` | `Science` | 4 |
| 105 | 100 | Presentaciones | `/admin/presentations` | `ViewInAr` | 5 |
| 106 | 100 | Formas farmacéuticas | `/admin/pharmaceuticalForms` | `Medication` | 6 |
| 107 | 100 | Vías de administración | `/admin/administrationRoutes` | `Route` | 7 |

Cada página es visible con su permiso `view`.

### Bloqueo (`transaction.service.js`, DEC-019) y bitácora

- `LOCK_ORDER` después de `USUARIO`: catálogos `PRODUCTO`, `CATEGORIA`, `MARCA`, `LABORATORIO`, `PRESENTACION`, `FORMA_FARMACEUTICA`, `VIA_ADMINISTRACION`; configuración `PARAMETRO`.
- `AUDIT_ENTITIES`: `PRODUCT: "PRODUCTO"` y `SETTING: "PARAMETRO"`. Los catálogos simples no tienen bitácora funcional (ADR-0002, decisión 9); productos sí (el precio importa); parámetros sí (cambian el comportamiento).

### Tablas y prefijos

`tbl_product_types` (`pty`), `tbl_categories` (`cat`), `tbl_brands` (`bra`), `tbl_laboratories` (`lab`), `tbl_presentations` (`prs`), `tbl_pharmaceutical_forms` (`phf`), `tbl_administration_routes` (`adr`), `tbl_products` (`prd`), `tbl_product_ingredients` (`pin`), `tbl_product_routes` (`prr`), `tbl_settings` (`set`). Columnas: en la spec.

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migraciones 0004–0015 | — | BD |
| 2 | Constantes, seed, `schema.prisma`, uniques, mock de Prisma | 1 | Servidor |
| 3 | Patrón maestro del servidor (`defineMaster`) y sus tests | 2 | Servidor |
| 4 | Los seis catálogos declarados y montados | 3 | Servidor |
| 5 | `money.utils.js` y módulo de productos (con tipos) | 2 | Servidor |
| 6 | Servicio de exportación y `export_products` | 5 | Servidor |
| 7 | Módulo de parámetros (`app/settings`) | 2 | Servidor |
| 8 | Patrón maestro del cliente (`MasterPage`) y pantallas de catálogos | 4 | Cliente |
| 9 | Pantalla de productos (diálogo propio, exportar) | 5, 6, 8 | Cliente |
| 10 | Pantalla de parámetros | 7 | Cliente |
| 11 | Documentación | 1–10 | Docs |

Las tareas 3, 5 y 7 no dependen entre sí.

---

## Tarea 1 — Crear las migraciones

| | |
| --- | --- |
| **Objetivo** | Las 11 tablas y las semillas existen en una BD provisionada desde cero |
| **Archivos** | `database/migrations/0004_create_product_types.sql` … `0014_create_settings.sql` (una tabla por archivo, en el orden de "Tablas y prefijos"), `0015_seed_catalog_pages_permissions.sql`; `database/migrations/README.md` (invariantes nuevas) |
| **Copiar la forma de** | `database/bdtemplate.sql` (`tbl_profiles`: columna generada `_active`, autoría, idempotencia, FK con nombre `tbl_<tabla>_<col>`) y `0002_seed_pages_permissions.sql` |
| **Reglas** | [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md) (encabezado, colación, `DECIMAL`, `CHECK`), [DEC-010](../../engineering/decisiones/DEC-010-nombres-tablas-columnas.md), [DEC-023](../../engineering/decisiones/DEC-023-indices-catalogos.md) |

**Criterios:** cada `UNIQUE` y `CHECK` de la spec existe con su nombre `uq_`/`ck_`; `tbl_product_types` sembrada con los 7 tipos; `tbl_settings` con `EXPIRY_WARNING_MONTHS = 6`; permisos y páginas de la tabla de arriba.

## Tarea 2 — Constantes, seed y esquema de Prisma

| | |
| --- | --- |
| **Objetivo** | El código conoce las tablas, los permisos, las entidades de bloqueo y los índices nuevos |
| **Archivos** | `server/src/common/constants/permissions.constants.js`, `server/prisma/seed.js` (páginas, permisos, tipos y la clave de parámetros con `upsert` que **no pisa** el valor), `server/prisma/schema.prisma` (modelos nuevos; relaciones de autoría `created_by_user`/`updated_by_user`/`deleted_by_user` con nombres `"<Entidad>CreatedBy"`), `server/src/common/services/transaction.service.js` (`LOCK_ORDER`, `LOCKABLE`), `server/src/common/services/audit.service.js`, `server/test/helpers/prisma.mock.js` (modelos nuevos) |
| **Reglas** | ADR-0003 (ids no se renumeran), DEC-019, DATABASE_STANDARD regla 13 |

**Criterios:** `test/common/constants/catalogs.test.js` pasa; `npx prisma validate` pasa.

## Tarea 3 — Patrón maestro del servidor

| | |
| --- | --- |
| **Objetivo** | Un catálogo se declara con `defineMaster` y obtiene sus seis rutas |
| **Archivos** | `server/src/common/services/master.service.js` (`defineMaster`, `createMasterService`), `server/src/common/utils/masterValidation.utils.js` (`createMasterSchemas`), `server/src/common/utils/masterRouter.utils.js` (`createMasterControllers`, `createMasterRouter`), `server/test/common/services/master.service.test.js` |
| **Copiar la forma de** | `security/profiles` (service, validation, controller, routes): el patrón generaliza exactamente ese comportamiento |
| **Reglas** | [DEC-020](../../engineering/decisiones/DEC-020-patron-maestro-servidor.md), [DEC-018](../../engineering/decisiones/DEC-018-selector-catalogos.md), [DEC-022](../../engineering/decisiones/DEC-022-filtros-listados.md), DEC-016, DEC-006 |

**Criterios:** crear con idempotencia; nombre duplicado → 409 con "Ya existe un/una <label> con ese nombre."; editar bloquea primero; `save` no cambia estado; desactivar o eliminar con dependientes → 409 con el conteo; selector solo activos más `includeId`.

## Tarea 4 — Declarar los seis catálogos

| | |
| --- | --- |
| **Archivos** | `server/src/modules/admin/<módulo>/<módulo>.service.js`, `.routes.js` y `.uniques.js` para `categories`, `brands`, `laboratories`, `presentations`, `pharmaceuticalForms`, `administrationRoutes`; `server/src/modules/main.routes.js`, `main.uniques.js` |
| **Datos** | Campos: `name` (100, único, en mayúsculas, filtro, orden) y `description` (255, opcional) . Dependientes: categorías, marcas, laboratorios y formas → `tbl_products`; presentaciones → `tbl_products` por `prd_sale_unit_prs_id` y `prd_content_prs_id`; vías → `tbl_product_routes` |

## Tarea 5 — Productos

| | |
| --- | --- |
| **Archivos** | `server/src/common/utils/money.utils.js` (+ test), `server/src/modules/admin/products/` (`products.service.js`, `productsTerms.js` con las reglas puras por tipo, `products.validation.js`, `products.controller.js`, `products.routes.js`, `products.uniques.js`), tests en `server/test/modules/admin/products/` |
| **Rutas** | `POST pagination_products`, `GET get_product`, `GET get_products_select`, `GET get_product_types` (solo sesión), `POST save_product`, `PUT change_status_product`, `PUT delete_product`, `POST export_products` |
| **Reglas** | [`COMPLEX_CRUD`](../../engineering/patterns/COMPLEX_CRUD.md), DEC-024 (precio como cadena), DEC-007 (bitácora en la misma transacción), spec "Reglas" 1–5 |

**Criterios:** medicamento sin forma, sin principio activo o sin vía → 400; no medicamento con datos de medicamento → 400; servicio con lote o vencimiento → se fuerza a 0; vencimiento sin lote → 400; IVA sí sin tarifa o tarifa fuera de (0, 100] → 400; cambiar el tipo al editar → 400; código duplicado → 409.

## Tarea 6 — Exportación

| | |
| --- | --- |
| **Archivos** | `server/package.json` (`exceljs`, `pdfkit`), `server/src/common/services/export.service.js` (`renderExport`, `findExportRows`, `EXPORT_MAX_ROWS = 5000`), `server/src/common/utils/validation.utils.js` (`exportFormatRule`) |
| **Reglas** | [DEC-027](../../engineering/decisiones/DEC-027-reportes-listados.md), [`LIST_EXPORT`](../../engineering/patterns/LIST_EXPORT.md) |

**Criterios:** mismos filtros que el listado; vacío → 422; más de 5.000 → 422; xlsx con el precio como número.

## Tarea 7 — Parámetros

| | |
| --- | --- |
| **Archivos** | `server/src/modules/app/settings/` (service, validation, controller, routes); `main.routes.js` (`/app/settings`) |
| **Rutas** | `GET get_settings` (permiso 2), `PUT save_setting` (permiso 3). `SETTING_DEFINITIONS` en el service: `EXPIRY_WARNING_MONTHS` entero de 1 a 36 |

**Criterios:** valor fuera de rango → 400 "Los meses de aviso deben ser un entero entre 1 y 36."; clave desconocida → 404; el cambio queda en la bitácora.

## Tarea 8 — Patrón maestro del cliente y pantallas de catálogos

| | |
| --- | --- |
| **Archivos** | `client/src/api/services/masterApi.js`, `client/src/ui-component/extended/MasterPage.jsx`, `MasterDialog.jsx`; `client/src/api/requests/<módulo>Api.js` y `client/src/views/admin/<módulo>/<Modulo>Page.jsx` por catálogo; `client/src/routes/MainRoutes.jsx`; `client/src/layout/MainLayout/Sidebar/menuIcons.js` (iconos nuevos) |
| **Copiar la forma de** | `client/src/views/security/profiles/ProfilePage.jsx` y `ProfileDialog.jsx` |
| **Reglas** | [DEC-021](../../engineering/decisiones/DEC-021-vista-maestro-cliente.md), [`FRONTEND_STANDARD`](../../engineering/standards/FRONTEND_STANDARD.md) |

## Tarea 9 — Pantalla de productos

`client/src/api/requests/productsApi.js`, `client/src/views/admin/products/ProductPage.jsx` y `components/ProductDialog.jsx`. El tipo se elige primero y decide los campos visibles: datos de medicamento solo con `isMedication`; lote y vencimiento se precargan desde el tipo; servicio oculta lote, vencimiento, estéril y cadena de frío; IVA muestra la tarifa con 19 por defecto. Exportar con `exportOptions`.

## Tarea 10 — Pantalla de parámetros

`client/src/api/requests/settingsApi.js`, `client/src/views/app/settings/SettingsPage.jsx`, ruta `/app/settings`.

## Tarea 11 — Documentación

`engineering/PROJECT_STATE.md`, `engineering/adr/0004-*.md` (orden de bloqueo), `engineering/STACK.md` (dependencias), `engineering/debt/TECHNICAL_DEBT.md` si algo queda pendiente.
