# Desglose en tareas: compras, inventario base y códigos de barras

**Propuesta aprobada:** [`SPEC_COMPRAS.md`](SPEC_COMPRAS.md), aprobada por el usuario el 2026-12-01.
**Clasificación:** workflow con operación entre módulos (nivel 4) en `purchasing/`, inventario de solo lectura en `inventory/` y un hijo nuevo del producto en `admin/products`.

Los datos fijados (tablas, columnas, permisos 300-305 y 400-401, páginas 300-302, mensajes, rutas, `COMPRA` y `LOTE` en `LOCK_ORDER`) están en la spec. Ninguna tarea los cambia. Esta ficha fija además lo que la spec deja al diseño:

| Tema | Decisión |
| --- | --- |
| Migraciones | `0023_create_product_barcodes.sql`, `0024_create_purchasing_inventory.sql` (motivos, compras, líneas, seriales de línea, historial, lotes, movimientos, seriales de inventario, costo por proveedor), `0025_seed_purchasing_pages_permissions.sql` |
| Motivos | `common/constants/transitionReasons.constants.js` (`TRANSITION_REASONS`, ids 1-4, ámbito `PURCHASE_CANCEL`), sembrados por la migración y por `seed.js`, con su test en `catalogs.test.js` |
| Lote sin número | `lot_number` nulo; `lot_number_key` generada `IFNULL(lot_number, '')` con `UNIQUE (prd_id, lot_number_key)` |
| Borrador incompleto | Al **guardar** el borrador, el lote y el vencimiento pueden faltar; se exigen al **confirmar**. Un producto que no maneja lote o vencimiento los guarda nulos siempre |
| `sta_id` de la compra | Solo 1 (vigente) o 3 (borrador eliminado): `CHECK (sta_id <> 3 OR pur_state = 'DRAFT')` |
| Pestañas | Por `pur_state` (`stateCounts`), no por `sta_id` |
| Existencias | Se calculan con `groupBy` sobre los movimientos; el listado filtra y pagina en memoria sobre los lotes que dejan pasar los filtros (decenas o cientos de lotes). Si crece, se pasa a una vista SQL (deuda) |
| Bitácora | `AUDIT_ENTITIES.PURCHASE = "COMPRA"`; operaciones `CONFIRM = "CONFIRMAR"` y `CANCEL = "ANULAR"` |
| Dinero | `money.utils.js` gana `lineAmounts(quantity, unitCost, vatRate)` y `sumMoney(values)`; nada fuera de ese archivo redondea (DEC-024) |

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migraciones 0023-0025; `db:setup`; `db pull`; nombres de relaciones de autoría | — | BD |
| 2 | Constantes: `PERMISSIONS.purchasing.purchases` (300-305) e `inventory.stock` (400-401), `TRANSITION_REASONS`, `seed.js` (páginas, permisos, motivos), `LOCK_ORDER`/`LOCKABLE` (`COMPRA`, `LOTE`), `AUDIT_*`, uniques registrados, `prisma.mock.js` | 1 | Servidor |
| 3 | `common/utils/barcode.utils.js` (`parseBarcode`, `normalizeGtin`, `isValidGtin`) con su test | — | Servidor |
| 4 | Productos: `barcodes` en el detalle y al guardar, búsqueda por código de barras, `get_product_by_barcode`, `add_product_barcode`, borrar los códigos al eliminar; tests | 2, 3 | Servidor |
| 5 | `purchasing/purchases`: `purchasesTerms.js` (estados, `TRANSITIONS`, `STATE_ALLOWS`, líneas y totales), service, validación, controller, rutas, uniques; tests de terms y de service (transiciones válidas, prohibidas, reintento, anulación sin existencia, rollback) | 2 | Servidor |
| 6 | `inventory/stock`: listado de lotes con existencia y aviso de vencimiento, opciones de filtro, exportación, kardex; tests | 5 | Servidor |
| 7 | Proveedor con compras no se elimina; sección "Proveedores" del producto (`get_product_suppliers`) | 5 | Servidor |
| 8 | Cliente: `BarcodeInput`, `CameraScanDialog` (`@zxing/browser`, carga diferida), APIs, códigos en `ProductDialog`, `PurchasePage` + `PurchaseDialog` + detalle, `StockPage` + kardex, rutas, íconos | 4-7 | Cliente |
| 9 | Documentación de la spec, sección "Documentación a actualizar" | 8 | Docs |

**Verificación de cada tarea:** `cd server && npm run lint && npm test`; en la 8 además `cd client && npm run lint && npm run build` y la revisión móvil (360 y 390 px con toques reales). Al final, prueba en vivo de la API: borrador, factura repetida, confirmar, reintento con la misma clave, existencias, anular con motivo, anular sin existencia, código de barras desconocido y asignado.

**Si una ficha no alcanza:** parar y reportar qué falta.
