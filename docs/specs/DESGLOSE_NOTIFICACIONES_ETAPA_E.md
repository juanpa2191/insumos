# Desglose en tareas: notificaciones, etapa E (avisos automáticos)

**Propuesta aprobada:** [`SPEC_NOTIFICACIONES.md`](SPEC_NOTIFICACIONES.md) (2026-12-02), etapa E: "aviso diario de vencimientos; existencia mínima por producto y aviso al cruzarla". Depende de la etapa D ([desglose](DESGLOSE_NOTIFICACIONES_ETAPA_D.md)): `tbl_notifications`, `createNotifications`, `publishNotifications`, `findUsersWithPermission`.
**Clasificación:** cambio de BD (dos tablas existentes) + job programado + efecto dentro de dos operaciones entre módulos que ya existen (despachar venta, anular compra) + campo del producto y filtro de existencias. Sin permiso nuevo.
**Estado:** implementado (fichas E1–E6, 2026-12-02). Tests unitarios, lint, build y prueba en vivo contra la API de desarrollo: mínimo inválido 400 (API) y CHECK en la BD; venta que deja el producto en su mínimo → un aviso por destinatario por Socket.IO, el reintento con la misma clave no repite, anular la venta no avisa; `npm run job -- lotExpiry` dos veces seguidas: la primera avisa el lote vencido, la segunda nada; en el navegador a 360/390 px: filtro "Bajo el mínimo" desde el enlace, panel con el resumen, enlace a vencidos, campo del producto con su validación.

## Decisiones del planificador

| # | Decisión | Por qué |
| --- | --- | --- |
| E1 | `prd_min_stock` es **`int` nulo** (no decimal como dice la spec), CHECK `>= 0`. Nulo = sin aviso. Un servicio (`tracksStock` falso) lo guarda nulo, como la cadena de frío | La existencia es un entero (`mov_quantity int`): un mínimo con decimales no se puede alcanzar exacto |
| E2 | El cruce del mínimo se evalúa **dentro de la transacción**, con el PRODUCTO ya bloqueado, después de escribir los movimientos: `antes = después + lo que salió`; avisa si `antes > mínimo` y `después <= mínimo`. Las notificaciones se crean en el mismo `tx` y se publican **después del commit** | La spec dice "después del commit"; evaluarlo bajo el bloqueo es exacto: dos ventas simultáneas del mismo producto no avisan dos veces, y si la venta falla no queda aviso |
| E3 | Existencia total del producto = suma de los movimientos de **todos** sus lotes (vencidos incluidos): `stockByProduct(client, prdIds)` en `stockLedger.js` | "Existencia total" de la spec; un mismo número que el listado sin filtros |
| E4 | Lo que sube la existencia (confirmar compra, anular venta) no avisa ni "rearma" nada: el cruce se calcula con antes y después, así que no hace falta guardar estado del aviso en el producto | Sin columna de estado extra |
| E5 | Cambiar el mínimo en el formulario del producto **no avisa** (no hubo movimiento); el filtro "Bajo el mínimo" de existencias lo muestra | Spec: el aviso sale al cruzarlo por un movimiento |
| E6 | Columnas `lot_expiring_notified_at` y `lot_expired_notified_at` (datetime nulo) en `tbl_inventory_lots`. Un lote ya vencido que nunca avisó "por vencer" avisa solo como vencido y se marcan **las dos** | Un aviso por etapa; no tiene sentido avisar "por vencer" algo vencido |
| E7 | Job `lotExpiry` (`CRON_LOT_EXPIRY`, `0 12 * * *`): una transacción; candidatos = lotes con fecha y la marca de su etapa en nulo, **con existencia > 0**. Un lote sin existencia no se marca (si después recibe unidades, avisa). La marca es un `updateMany` condicionado a la marca nula: si cuenta menos que los candidatos, otra corrida ganó y se deshace todo | Spec: "corrido dos veces seguidas no duplica avisos" |
| E8 | **Un resumen por etapa y por destinatario** por corrida: "3 lotes entraron en aviso de vencimiento" / "2 lotes vencieron con existencia"; hasta 10 líneas `CÓDIGO · lote L · vence AAAA-MM-DD · N und`, y "y N más.". Sin destinatarios, igual se marcan | Spec, "Un resumen por corrida" |
| E9 | Aviso de existencia baja: uno por producto que cruzó, a cada destinatario. Título "Existencia baja: <código>", texto "<nombre>: quedan N <unidad> (mínimo M)." | Spec |
| E10 | Destinatarios: usuarios activos con `inventory.stock.view` (400), `findUsersWithPermission` | Spec, "Destinatarios" |
| E11 | Enlaces: `/inventory/stock?expiry=EXPIRING`, `/inventory/stock?expiry=EXPIRED`, `/inventory/stock?level=LOW&product=<código>`. La pantalla de existencias toma los filtros de la URL (lista blanca: `product`, `expiry`, `level`, `stock`); se mantiene "Con existencia", salvo con `level` (el producto pudo quedar en cero: se ven todos sus lotes) | Un enlace de la campana abre lo que avisa |
| E12 | Filtro nuevo de existencias `level`: `LOW` "Bajo el mínimo" (existencia total del producto ≤ mínimo) y `OK` "Sobre el mínimo"; los productos sin mínimo no entran en ninguno. Desplegable con conteos (DEC-040) | Spec: "Existencias muestra además un filtro Bajo el mínimo" |
| E13 | La anulación de una venta, que devuelve unidades, no se toca. La anulación de compra y el despacho de venta reciben el aviso; los ajustes de inventario lo usarán cuando existan (`notifyLowStockCrossings` es reutilizable) | Spec |

## Fichas

### E1. Migración `0037_create_stock_alerts.sql`

- `tbl_products`: `prd_min_stock int DEFAULT NULL AFTER prd_cold_chain`, CHECK `ck_products_min_stock` (`IS NULL OR >= 0`).
- `tbl_inventory_lots`: `lot_expiring_notified_at datetime NULL`, `lot_expired_notified_at datetime NULL`.
- Aplicar, `npx prisma db pull`, `npx prisma generate`; invariantes en `database/migrations/README.md` (INV-D37).

### E2. `stockByProduct` y `notifyLowStockCrossings` (servidor)

- `stockLedger.js`: `stockByProduct(client, prdIds)` → Map prd_id → existencia total.
- `modules/inventory/stock/stockAlerts.js` (es del inventario y lo usan ventas y compras, como `stockLedger.js`):
  - `lowStockCrossings(tx, removedByProduct)` → productos que cruzaron (E2).
  - `notifyLowStockCrossings(tx, removedByProduct)` → crea las notificaciones (E9, E10) y devuelve las filas.
  - `runLotExpiryAlerts({ now })` → job (E6–E8), devuelve `{ expiring, expired, notifications }`.
- **Tests:** cruce exacto (antes 6, sale 1, mínimo 5 → avisa; antes 5 → no), sin mínimo no avisa, servicio no cuenta; job: vencido marca las dos, sin existencia no marca, segunda corrida con la marca no avisa, conteo de marca distinto → error, resumen con "y N más".

### E3. Despachar venta y anular compra

- `dispatchSale` y `cancelPurchase`: dentro del `tx`, después de los movimientos, `notifyLowStockCrossings`; las filas salen por una variable del cierre y se publican después de `runIdempotent` (un reintento por idempotencia no vuelve a crear ni publicar).
- **Tests:** el despacho llama al aviso con lo que salió por producto y publica después.

### E4. Producto: existencia mínima

- `productsTerms.resolveProduct`: `prd_min_stock` (nulo si es servicio). Validación `minStock` entero 0–1.000.000 opcional. Controller, `LIST_SELECT`, DTO `minStock`, bitácora (`AUDITED_FIELDS`).
- Cliente `ProductDialog`: campo "Existencia mínima" en la sección "Control" (solo productos físicos), ayuda "Vacío: sin aviso de existencia baja.".

### E5. Existencias: filtro "Bajo el mínimo" y filtros desde la URL

- Servidor: `level` en `stock.validation.js` y `stock.service.js` (fila con `minStock` y `productStock`).
- Cliente `StockPage`: filtro "Mínimo" (facet), filtros iniciales desde `useSearchParams` (lista blanca), remonta al cambiar la URL.

### E6. Job y documentación

- `cron/index.js`: `lotExpiry`. `.env.template`: `CRON_LOT_EXPIRY`.
- PROJECT_STATE, ARCHITECTURE (job), STACK (variable), SPEC (estado), este desglose.
