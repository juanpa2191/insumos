# Desglose en tareas: ventas

**Propuesta aprobada:** [`SPEC_VENTAS.md`](SPEC_VENTAS.md), aprobada por el usuario el 2026-12-02 (junto con [`SPEC_COBRO.md`](SPEC_COBRO.md), que se desglosa aparte).
**Clasificación:** workflow con operación entre módulos (nivel 4) en `sales/`, con salidas de inventario en `inventory/stock/stockLedger.js` y la desactivación de direcciones en `partners/customers`.

Los datos fijados (tablas, columnas, permisos 500-505, página 303, mensajes, rutas, `VENTA` en `LOCK_ORDER`) están en la spec. Ninguna tarea los cambia. Esta ficha fija además lo que la spec deja al diseño:

| Tema | Decisión |
| --- | --- |
| Migraciones | `0026_create_sales.sql` (motivos `SALE_CANCEL` ids 5-9, `cad_active`, ventas, líneas, seriales de línea, historial, columnas y CHECK nuevos de movimientos), `0027_seed_sales_pages_permissions.sql` |
| Módulo | `server/src/modules/sales/sales/` (`sales.routes.js`, `.controller.js`, `.service.js`, `.validation.js`, `.uniques.js`, `salesTerms.js`), montado en `main.routes.js` en `/sales/sales`. Cliente: `client/src/views/sales/sales/`, `client/src/api/requests/salesApi.js` |
| Motivos | `TRANSITION_REASONS` gana `SALE_*` (5 `TYPING_ERROR`, 6 `DUPLICATED`, 7 `CUSTOMER_RETURN`, 8 `NOT_DELIVERED`, 9 `OTHER`) y `REASON_SCOPES.SALE_CANCEL` |
| Borrador incompleto | Al **guardar** el borrador, el lote puede faltar; se exige al **despachar**. Un servicio siempre guarda `lot_id` nulo. El lote debe ser del producto de la línea (400 al guardar) |
| Líneas repetidas | El servidor une las líneas con el mismo producto y lote (suma cantidades, conserva el precio de la primera) |
| `sta_id` de la venta | 1 o 3 (borrador eliminado): `CHECK (sta_id <> 3 OR sal_state = 'DRAFT')` |
| Costo del lote | `stockLedger.lotUnitCosts(tx, lotIds)`: Σ(cantidad × costo) / Σ cantidad de los movimientos `PURCHASE` y `PURCHASE_CANCEL` del lote, redondeado con `money.utils`. Lote sin entradas con costo (cargado del portafolio): nulo |
| Salidas | `stockLedger.removeStock(tx, { lines, ctx })`: verifica bajo bloqueo la existencia por lote (suma de lo que saca la venta de cada lote), escribe movimientos `SALE` negativos y marca los seriales `SOLD`. `stockLedger.returnStock` escribe `SALE_CANCEL` y devuelve los seriales a `IN_STOCK` |
| Vencido | Lote con `lot_expiry_date < sal_date` (fecha de la venta) |
| `get_available_lots` | Lotes del producto con existencia > 0. Orden: vencimiento ascendente, sin vencimiento al final, luego `lot_id`. Estado de vencimiento con `stock.service.expiryState` y el parámetro de meses; `sellable = estado <> EXPIRED` |
| Bitácora | `AUDIT_ENTITIES.SALE = "VENTA"`; operación nueva `DISPATCH = "DESPACHAR"`; anular usa `CANCEL` |
| Dirección inactiva | `cad_active` (tinyint, 1). Al guardar un cliente, una dirección quitada se borra si ninguna venta la usa; si la usa, se marca `cad_active = 0`. Las inactivas no salen en `get_customer` ni en el listado; `get_sale` la muestra igual |
| Pestañas | Por `sal_state` (`stateCounts`) |

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migraciones 0026-0027; `db:setup` o arranque; `npx prisma db pull`; nombres de relaciones como en compras | — | BD |
| 2 | Constantes: `PERMISSIONS.sales.sales` (500-505), `TRANSITION_REASONS` de venta, `seed.js` (página 303, permisos, motivos), `LOCK_ORDER`/`LOCKABLE` (`VENTA` tras `COMPRA`), `AUDIT_ENTITIES.SALE`, `AUDIT_OPERATIONS.DISPATCH`, uniques registrados en `main.uniques.js`, modelos en `prisma.mock.js` | 1 | Servidor |
| 3 | `stockLedger.js`: `MOVEMENT_TYPES.SALE`/`SALE_CANCEL` y nombres, `lotUnitCosts`, `removeStock`, `returnStock`; tests | 2 | Servidor |
| 4 | `partners/customers`: `cad_active`, desactivar en vez de borrar la dirección usada; filtrar inactivas; test | 2 | Servidor |
| 5 | `sales/sales`: `salesTerms.js` (estados, `TRANSITIONS`, `STATE_ALLOWS`, líneas, totales, guardas de despacho), service, validación, controller, rutas; tests de terms y de service (borrador, lote ajeno, despacho, existencia insuficiente, vencido, reintento, anulación, rollback) | 3, 4 | Servidor |
| 6 | Kardex (`get_lot_movements`) con el número de venta y el cliente | 5 | Servidor |
| 7 | Cliente: `salesApi.js`, `SalePage` + `SaleDialog` (lotes FEFO, partir línea, lector) + detalle + anular, ruta, ícono `PointOfSale` | 5, 6 | Cliente |
| 8 | Documentación de la spec, sección "Documentación a actualizar" | 7 | Docs |

**Verificación de cada tarea:** `cd server && npm run lint && npm test`; en la 7 además `cd client && npm run lint && npm run build` y la revisión móvil (360 y 390 px). Al final, prueba en vivo de la API: borrador, despacho, existencia insuficiente, lote vencido, reintento con la misma clave, anulación con motivo, kardex.

**Si una ficha no alcanza:** parar y reportar qué falta.
