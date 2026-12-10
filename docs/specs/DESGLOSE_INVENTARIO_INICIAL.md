# Desglose en tareas: inventario inicial

**Propuesta aprobada:** [`SPEC_INVENTARIO_INICIAL.md`](SPEC_INVENTARIO_INICIAL.md), aprobada por el usuario el 2026-12-09, con las decisiones propuestas tal como están: costo obligatorio solo para confirmar, proveedor opcional e informativo, sin compras de 2026 y sin importar desde Excel.
**Clasificación:** workflow con operación entre módulos (nivel 4) en `inventory/openingStocks`, con entradas de inventario en `inventory/stock/stockLedger.js`.

Los datos que fija la spec no se cambian en ninguna tarea:

- tablas, columnas y estados;
- permisos 410–414 y página 304;
- mensajes;
- rutas de la API;
- tipos de movimiento `OPENING` y `OPENING_CANCEL`;
- la regla de "solo lotes en cero".

Este desglose fija además lo que la spec deja al diseño:

| Tema | Decisión |
| --- | --- |
| Migraciones | `0043_create_opening_stocks.sql`: motivos, las tres tablas, columnas `ops_id` y `osl_id` y CHECK nuevos de movimientos. `0044_seed_opening_stocks_pages_permissions.sql`: página 304 y permisos 410–414 al Administrador |
| Módulo del servidor | `server/src/modules/inventory/openingStocks/`, con `openingStocks.routes.js`, `.controller.js`, `.service.js`, `.validation.js`, `.uniques.js` y `openingStocksTerms.js`. Se monta en `main.routes.js` en `/inventory/opening_stocks` |
| Cliente | `client/src/views/inventory/openingStocks/` (`OpeningStockPage.jsx`, `components/`) y `client/src/api/requests/openingStocksApi.js`. Ruta `inventory/opening-stocks`. Título "Inventario inicial" |
| Motivos | Ámbito `REASON_SCOPES.OPENING_STOCK_CANCEL = "OPENING_STOCK_CANCEL"`: 24 `TYPING_ERROR` "Error al registrar", 25 `DUPLICATED` "Conteo registrado dos veces", 26 `RECOUNT` "Se repite el conteo", 27 `OTHER` "Otro (explicar)" (exige observación) |
| Bloqueo | `LOCK_ORDER` agrega `INVENTARIO_INICIAL` entre `VENTA` y `DOCUMENTO_COBRO`. `LOCKABLE.INVENTARIO_INICIAL = { table: "tbl_opening_stocks", idColumn: "ops_id" }` |
| Bitácora | `AUDIT_ENTITIES.OPENING_STOCK = "INVENTARIO_INICIAL"`. Crear y editar el encabezado usan `CREATE` y `UPDATE`; eliminar, `DELETE`; confirmar, `CONFIRM`; anular, `CANCEL`. Las líneas no escriben bitácora: la instantánea completa va al confirmar |
| `sta_id` del documento | 1, o 3 si es un borrador eliminado: `CHECK (sta_id <> 3 OR ops_state = 'DRAFT')`, como en ventas |
| Número a mostrar | `II-` + `ops_id` con 6 dígitos (`openingStockNumber` en terms) |
| Línea en el borrador | Se guarda aunque falten el costo, el lote o el vencimiento. El lote y el vencimiento se exigen al **confirmar**, según el producto (las mismas reglas que la línea de compra, `purchasesTerms`) |
| Leer el mismo producto y lote | `save_opening_stock_line` sin `oslId` sobre un par producto–lote que ya existe en el documento responde 409 `{ oslId }` "Ese lote ya está en el conteo." El cliente nunca llega ahí: suma en la línea que ya tiene. Es un resguardo |
| Control de la línea | `updatedAt` (ISO) obligatorio al cambiar una línea. Si no coincide con `osl_update_at`, responde 409 "Otra persona cambió esta línea: revisa la cantidad." |
| Costo propuesto | `proposedCost(prdId)`: 1) el `spr_last_unit_cost` de `tbl_supplier_products` del producto con el `spr_last_invoice_date` más reciente, con `source: "LAST_PURCHASE"`; 2) `prd_sale_price ÷ (1 + prd_profit_percent/100)` redondeado a peso con `money.utils`, con `source: "PRICE_MARGIN"`; 3) `{ unitCost: null, source: null }` |
| Totales | `ops_total_units` = Σ cantidad. `ops_total_value` = Σ `osl_value` de las líneas con costo (DEC-024). Se recalculan en cada guardado o eliminación de una línea |
| Existencia 0 | Al confirmar, después de `obtainLot`, `stockByLot(tx, lotIds)` y un 409 por el primer lote con existencia distinta de 0 |
| Anular | `reverseEntries(tx, { entries, type: OPENING_CANCEL, purId: null, pulIds: [], ctx })` pasa `ops_id` y `osl_id`. `reverseEntries` gana el parámetro `opsId` y escribe `ops_id` y `osl_id` desde la entrada. Después, `notifyLowStockCrossings`, como en compras |
| Pestañas | Por `ops_state` (`stateCounts`) |

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migraciones 0043 y 0044; aplicar con el arranque o con `npm run db:setup`; `npx prisma db pull`; nombres de relaciones como en compras | — | BD |
| 2 | Constantes y semilla: `PERMISSIONS.inventory.openingStocks`, motivos, `seed.js` (página, permisos, motivos), `LOCK_ORDER` y `LOCKABLE`, `AUDIT_ENTITIES`, uniques en `main.uniques.js`, modelos en `prisma.mock.js` | 1 | Servidor |
| 3 | `stockLedger.js`: tipos y nombres `OPENING` y `OPENING_CANCEL`, `addMovement` con `opsId` y `oslId`, `reverseEntries` con `opsId`, y `lotUnitCosts` con las entradas de inventario inicial. `stock.service.js`: `lastCostByLot` y el kardex con `II-…` y la fecha de corte. Tests | 2 | Servidor |
| 4 | `openingStocks`: terms (estados, `TRANSITIONS`, `STATE_ALLOWS`, número, totales, guardas), service, validación, controller y rutas. Tests de terms y de service | 3 | Servidor |
| 5 | Cliente: API, listado, pantalla de conteo (lector, hoja del producto, líneas, pie), tabla de costos desde `lg`, detalle y anulación, ruta | 4 | Cliente |
| 6 | Documentación: la sección "Documentación a actualizar" de la spec | 5 | Docs |

---

## Tarea 1 — Migraciones del inventario inicial

| | |
| --- | --- |
| **Objetivo** | La BD tiene las tablas del inventario inicial, los motivos, la página y los permisos, y los movimientos aceptan `OPENING` y `OPENING_CANCEL` |
| **Archivos** | `database/migrations/0043_create_opening_stocks.sql`, `database/migrations/0044_seed_opening_stocks_pages_permissions.sql`, `database/migrations/README.md`, `server/prisma/schema.prisma` (con `db pull`) |
| **Copiar la forma de** | `0024_create_purchasing_inventory.sql`: tablas, historial, motivos y CHECK. `0026_create_sales.sql`: cómo se reemplazan `ck_inventory_movements_type` y `_quantity`. `0038_create_billing_notes.sql`: la última versión de esos CHECK. `0027` y `0025`: página y permisos |
| **Reglas** | [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md), DEC-006 (seis columnas de autoría), WORKFLOW_STANDARD regla 4 (historial) |

**Datos concretos**

- **`tbl_opening_stocks`** (prefijo `ops`): las columnas de la spec, más autoría, `ops_idempotency_key` y `_hash` con `UNIQUE`, y `sta_id` con FK.
  - CHECK de estado: `DRAFT`, `CONFIRMED` o `CANCELLED`.
  - CHECK `ops_confirmed_at`: no nulo si y solo si el estado no es `DRAFT`.
  - CHECK de `sta_id` (ver la decisión de arriba).
  - `ops_total_units >= 0` y `ops_total_value >= 0`.
- **`tbl_opening_stock_lines`** (prefijo `osl`):
  - columna generada `osl_lot_number_key` = `UPPER(TRIM(IFNULL(osl_lot_number,'')))`, igual que `lot_number_key`;
  - `UNIQUE (ops_id, prd_id, osl_lot_number_key)`;
  - CHECK `osl_quantity >= 1`, `osl_unit_cost IS NULL OR >= 0`, y `osl_value` nulo si y solo si `osl_unit_cost` es nulo;
  - FK a `tbl_opening_stocks`, `tbl_products`, `tbl_brands`, `tbl_laboratories`, `tbl_suppliers`, `tbl_inventory_lots` y `tbl_users`.
- **`tbl_opening_stock_status_history`** (prefijo `osh`): copiar `tbl_purchase_status_history`.
- **Movimientos:**
  - `ops_id` y `osl_id`: int nulos, con FK e índice `idx_inventory_movements_opening_stock`;
  - tipo: la lista de 0038 más `OPENING` y `OPENING_CANCEL`;
  - signo: `OPENING > 0` y `OPENING_CANCEL < 0`;
  - CHECK nuevo `ck_inventory_movements_opening`: `mov_type NOT IN ('OPENING','OPENING_CANCEL') OR ops_id IS NOT NULL`.
- **Motivos:** ids 24–27 (arriba).
- **0044:**
  - página `(304, 300, 'Inventario inicial', '/inventory/opening-stocks', 'Inventory', 4, 'item')`;
  - permisos `(410, 304, 'inventory.openingStocks.view', 'Ver inventarios iniciales')`, 411 `create` "Registrar inventarios iniciales", 412 `confirm` "Confirmar inventarios iniciales", 413 `cancel` "Anular inventarios iniciales", 414 `export` "Exportar inventarios iniciales";
  - todos al perfil Administrador, como en 0027.

**Criterios:** la BD de desarrollo arranca con las migraciones aplicadas; `db pull` deja los tres modelos y las relaciones nuevas en `tbl_inventory_movements`; el test de catálogos contra migraciones pasa después de la tarea 2.

## Tarea 2 — Constantes, semilla y bloqueo

| | |
| --- | --- |
| **Objetivo** | El servidor conoce permisos, motivos, página, bloqueo y entidad de bitácora del inventario inicial |
| **Archivos** | `server/src/common/constants/permissions.constants.js`, `transitionReasons.constants.js`, `server/prisma/seed.js`, `server/src/common/services/transaction.service.js`, `server/src/common/services/audit.service.js`, `server/src/modules/main.uniques.js`, `server/test/helpers/prisma.mock.js`, y `openingStocks.uniques.js` (nuevo, vacío de reglas si no hay `UNIQUE` con mensaje propio, o con `uq_opening_stock_lines_lot`: "Ese lote ya está en el conteo.") |
| **Copiar la forma de** | Las entradas de `sales` en cada archivo |
| **Datos** | `PERMISSIONS.inventory.openingStocks = { view: 410, create: 411, confirm: 412, cancel: 413, export: 414 }`. El resto, en la tabla de arriba |

**Criterios:** `npm test` en verde, incluidos los guardianes de catálogos y permisos.

## Tarea 3 — Kardex y costo del lote

| | |
| --- | --- |
| **Objetivo** | El inventario reconoce las entradas del inventario inicial: existencia, costo del lote, último costo y kardex |
| **Archivos** | `server/src/modules/inventory/stock/stockLedger.js`, `stock.service.js`, y sus tests en `server/test/modules/inventory/` |
| **No tocar** | Compras y ventas. Su comportamiento no cambia |
| **Datos** | `MOVEMENT_NAMES.OPENING = "Inventario inicial"` y `OPENING_CANCEL = "Anulación de inventario inicial"`. `lotUnitCosts` filtra `PURCHASE`, `PURCHASE_CANCEL`, `OPENING` y `OPENING_CANCEL`. `lastCostByLot` filtra `PURCHASE` y `OPENING`. El kardex muestra `document: "II-000012"` y `cutDate` cuando el movimiento tiene `ops_id` |

**Criterios:**

- Test: un lote con una entrada `OPENING` de 10 a $1.000 tiene costo 1.000 y existencia 10.
- Test: un lote con `PURCHASE` y `OPENING` promedia las dos entradas.
- Los tests existentes de compras y ventas siguen en verde.

## Tarea 4 — Módulo `inventory/openingStocks` (servidor)

| | |
| --- | --- |
| **Objetivo** | La API de la spec, sección "API", funciona con sus guardas, bloqueos, idempotencia y mensajes |
| **Archivos** | Los seis archivos del módulo, `server/src/modules/main.routes.js`, y los tests `server/test/modules/inventory/openingStocks/openingStocksTerms.test.js` y `openingStocks.service.test.js` |
| **Copiar la forma de** | `server/src/modules/purchasing/purchases/`: borrador, confirmar con `obtainLot` bajo bloqueo de `PRODUCTO`, anular con `reverseEntries`, historial, idempotencia y exportación |
| **Reglas** | [`ENDPOINT_STANDARD`](../../engineering/standards/ENDPOINT_STANDARD.md), [`WORKFLOW_STANDARD`](../../engineering/standards/WORKFLOW_STANDARD.md), ADR-0004, DEC-024, INV-I1, INV-I2 e INV-I8 a INV-I10 de la spec |
| **Mensajes** | Los de "Escenarios de fallo" de la spec, al pie de la letra |

**Tests mínimos del service:**

- crear con reintento: la misma clave da un solo documento;
- guardar una línea, y que la línea sin costo se guarde;
- cambiar una línea con un `updatedAt` viejo: 409;
- confirmar:
  - sin costo: 400 con los códigos;
  - con lote con existencia: 409;
  - con lote nuevo: lo crea con la identidad de la línea;
  - con lote del portafolio: usa el existente;
  - reintento con la misma clave: el resultado previo;
  - ya confirmado con otra clave: 409;
  - falla a mitad: rollback;
- anular:
  - con unidades vendidas: 409;
  - con motivo "Otro" sin observación: 400.

**Criterios:** tests, lint y pruebas por API con `curl` (o el `.http` que usan las otras fichas): casos válido, inválido, sin permiso (403) y sin sesión (401).

## Tarea 5 — Pantallas

| | |
| --- | --- |
| **Objetivo** | Contar desde el teléfono, llenar los costos en el computador, confirmar y anular, como en "Pantallas" de la spec |
| **Archivos** | `client/src/api/requests/openingStocksApi.js`, `client/src/views/inventory/openingStocks/OpeningStockPage.jsx` y `components/` (`OpeningStockDialog.jsx` para contar, `CountLineSheet.jsx` para la hoja del producto, `OpeningStockLines.jsx`, `OpeningStockDetailDialog.jsx`, `CancelOpeningStockDialog.jsx`, `OpeningStockStateChip.jsx`), `client/src/routes/MainRoutes.jsx` (ruta con `guarded('inventory.openingStocks.view', …)`) |
| **Copiar la forma de** | `client/src/views/purchasing/purchases/`: listado, `PurchaseDialog` (lector y `ProductSearch`), `PurchaseLines` (`EditableList`), detalle y anulación |
| **Reglas** | [`FRONTEND_STANDARD`](../../engineering/standards/FRONTEND_STANDARD.md), [`DESIGN_SYSTEM`](../../engineering/standards/DESIGN_SYSTEM.md); móvil primero con áreas táctiles de 44 px |

**Comportamiento:**

- Cada guardado de línea va al servidor en el momento.
- Leer un producto y lote que ya está en el conteo suma 1 en el cliente y envía la cantidad final con su `updatedAt`.
- Ante un 409 por cambio de otra persona, se recarga esa línea y se muestra el mensaje.

**Criterios:**

- lint y build del cliente;
- revisión con toques táctiles a 360 y 390 px: crear un conteo, leer un producto, elegir un lote del portafolio, crear "Otro lote", sumar con una segunda lectura, editar la cantidad, quitar una línea;
- a 1440 px: llenar costos en la tabla y confirmar;
- sin el permiso `confirm`, no aparece "Confirmar".

## Tarea 6 — Documentación

Los documentos de la sección "Documentación a actualizar" de la spec. En `PROJECT_STATE`, el inventario inicial pasa a "Implementado" con lo probado. En `TECHNICAL_DEBT`, se cierra "Carga inicial de existencias" y queda "Ajustes de inventario".

---

**Verificación de cada tarea:** `cd server && npm run lint && npm test`. En la 5, además, `cd client && npm run lint && npm run build`. Al final, prueba en vivo por API:

- conteo con línea sin costo;
- confirmar rechazado por falta de costo;
- lote con existencia rechazado;
- confirmación;
- la venta propone el lote con su cantidad;
- reintento con la misma clave;
- anulación con y sin unidades vendidas;
- kardex.

Los datos de prueba se borran después.

**Si una ficha no alcanza:** parar y reportar qué falta.
