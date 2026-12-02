# Desglose en tareas: historial de precios

**Propuesta aprobada:** [`SPEC_HISTORIAL_PRECIOS.md`](SPEC_HISTORIAL_PRECIOS.md), aprobada por el usuario el 2026-12-02 con las decisiones 1-10 (sin gráfica).
**Clasificación:** consulta de solo lectura en `admin/products` sobre compras y bitácora, más una tarjeta en el inicio. Sin cambios de tablas.

| Tema | Decisión |
| --- | --- |
| Migración | `0030_seed_price_history_permission.sql`: `per_id` 107, página 101, `admin.products.priceHistory`, "Ver historial de precios", al Administrador |
| `money.utils` | `variationPercent(previous, current)`: `(current / previous − 1) × 100` a 2 decimales; null si no hay anterior o es 0. Sin tope de rango (solo se muestra) |
| Servidor | `server/src/modules/admin/products/productPriceHistory.js` con `getPriceHistory(prdId)` y `paginationPriceChanges({ first, rows, search, trend })`; validación, controller y rutas en los archivos del módulo |
| Compras por producto | Líneas de compras `CONFIRMED` del producto, agrupadas por `pur_id`: cantidad sumada, costo `weightedUnitCost`. Orden: `pur_invoice_date` y `pur_id` descendentes |
| Origen del precio | Filas `PRODUCTO` de `prd_sale_price`/`prd_profit_percent` agrupadas por `aud_operation_id`; en la misma operación, una fila `COMPRA` con operación `CONFIRMAR` → "Compra C-…", `VENTA` con `DESPACHAR` → "Venta V-…"; si no, "Producto" |
| `trend` | `UP` variación > 0, `DOWN` < 0, `SAME` = 0 o sin compra anterior |
| Cliente | `views/admin/products/components/PriceHistoryDialog.jsx` (`forwardRef` con `show(prdId)`), acción en `ProductPage`, tarjeta `views/dashboard/components/PriceChangesCard.jsx` |

## Orden

| # | Tarea | Capa |
| --- | --- | --- |
| 1 | Migración 0030, constante `editPrice`→`priceHistory: 107`, `seed.js` | BD |
| 2 | `variationPercent` + test; `productPriceHistory.js`; validación, controller, rutas; tests | Servidor |
| 3 | API del cliente, diálogo, acción en productos, tarjeta del inicio | Cliente |
| 4 | `PROJECT_STATE`, `migrations/README`, `TECHNICAL_DEBT` | Docs |

**Verificación:** `cd server && npm run lint && npm test`; `cd client && npm run lint && npm run build`; prueba en vivo con el producto 35.
