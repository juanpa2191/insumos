# Spec: tablero de ventas del inicio (fase 1)

**Estado:** aprobada por el usuario el 2026-12-07 ("sí, apruebo, empieza con la fase 1").
**Clasificación:** consulta de solo lectura (sin tablas nuevas) en un módulo nuevo `app/dashboard`, más pantallas en el inicio. Un permiso nuevo y una dependencia nueva del cliente (`react-apexcharts`, la librería que ya fijan [`STACK.md`](../../engineering/STACK.md) y [`DESIGN_SYSTEM`](../../engineering/standards/DESIGN_SYSTEM.md), "Gráficos").

## Problema

El inicio solo muestra la variación de precios. El usuario quiere ver qué se vende, a quién y cuándo, y poder bajar de una cifra a las ventas de las que sale (drill-down).

## Alcance de la fase 1

1. Indicadores: ventas netas del periodo frente al periodo anterior de igual duración, número de ventas, valor promedio por venta y, con permiso de costo, margen bruto y su porcentaje.
2. Ventas por mes (barras).
3. Productos más vendidos (top 10).
4. Clientes que más compran (top 10).
5. Producto más vendido de cada mes (tabla).
6. Clientes que dejaron de comprar.
7. Drill-down desde cada gráfica hasta la lista de ventas y el detalle de la venta.

Fuera de la fase 1 (fase 2): dinero en riesgo por vencimiento, productos sin movimiento, valor del inventario, ventas por categoría/marca/laboratorio/municipio, compras por proveedor, devoluciones. Cartera espera a pagos.

## Decisiones

| # | Tema | Decisión |
| --- | --- | --- |
| 1 | Qué es una venta | Líneas de ventas `DISPATCHED` no eliminadas, por `sal_date` dentro del periodo. Borradores y anuladas no cuentan |
| 2 | Valor | Subtotal sin IVA (`sll_subtotal`) menos el subtotal devuelto en notas crédito **con devolución emitidas** (`bdl_subtotal` de las líneas con `sll_id`). Unidades: cantidad menos la devuelta. La devolución resta en el mes de la venta |
| 3 | Notas de solo valor y débito | No cuentan: son ajustes del cobro y no se atribuyen a un producto. Se verán con cartera |
| 4 | Margen | Valor neto − unidades netas × `sll_unit_cost`, solo de las líneas con costo; porcentaje = margen / valor neto de esas líneas. Solo con `admin.products.editPrice` (106), el permiso que ya muestra el costo |
| 5 | Periodo | `from` y `to` (AAAA-MM-DD) obligatorios, hasta 731 días. El cliente propone los últimos 12 meses (del primer día del mes de hace 11 meses a hoy) |
| 6 | Permiso | `app.dashboard.sales` (4), "Ver indicadores de ventas", página Inicio (2), al Administrador. Rango 1-9 de `app` |
| 7 | Métrica | `value` (pesos) o `units`; `value` por defecto. El orden de los rankings y el producto del mes siguen la métrica |
| 8 | Rankings | Top `limit` (5–20, 10 por defecto) por producto o cliente, con filtros opcionales de producto, cliente y mes. Devuelve también el total del filtro y lo que queda en "otros" |
| 9 | Clientes que dejaron de comprar | Clientes con al menos una venta despachada y ninguna en los últimos `days` días (30–365, 60 por defecto). Listado paginado por nombre, con la última venta, días sin comprar y número de ventas |
| 10 | Drill-down | Un solo diálogo con migas de pan. El camino se guarda en la URL (`?drill=`), así el botón atrás sube un nivel. Desde un mes: productos → clientes → ventas. Desde un producto: meses → clientes → ventas. Desde un cliente: meses → productos → ventas. La venta abre su detalle si el usuario tiene `sales.sales.view` |
| 11 | Cifras en el cliente | El servidor manda importes como texto (DEC-024); el cliente los muestra con `fMoneyText`. Solo el largo de la barra se calcula con `Number` sobre el texto: es geometría, no un importe que se muestre |

## API (`/api/app/dashboard`, todas con `verifyToken` y `requirePermission(4)`)

| Ruta | Entrada | Salida |
| --- | --- | --- |
| `GET /get_summary` | `from`, `to` | `{ current, previous, canSeeCost }`; cada periodo: `{ from, to, value, units, salesCount, averageValue, margin?, marginPercent? }` |
| `GET /get_monthly` | `from`, `to`, `metric`, `prdId?`, `cusId?` | `{ months: [{ month: "2026-11", value, units, salesCount, margin?, topProduct: { prdId, code, name, value, units } \| null }], canSeeCost }` (todos los meses del periodo, aunque estén en cero) |
| `GET /get_ranking` | `from`, `to`, `dimension` (`product`/`customer`), `metric`, `prdId?`, `cusId?`, `month?`, `limit?` | `{ items: [{ id, code, name, value, units, salesCount, margin? }], total: { value, units }, others: { value, units }, canSeeCost }` |
| `POST /pagination_sales` | `from`, `to`, `prdId?`, `cusId?`, `month?`, `first`, `rows` | Paginado de ventas: `{ salId, number, date, customerName, total, value, units }` (`value` y `units`: del producto filtrado, o de toda la venta) |
| `POST /pagination_inactive_customers` | `days?`, `first`, `rows` | Paginado: `{ cusId, name, document, lastSaleDate, daysWithoutSale, salesCount }` |

`month` (AAAA-MM) restringe el periodo a ese mes (intersección con `from`–`to`).

## Riesgos

- En la BD de desarrollo no hay ventas reales: la prueba en vivo necesita ventas de prueba.
- Las sumas se hacen en MySQL con `$queryRaw` parametrizado (DEC-001); las piezas dinámicas (columna de agrupación) salen de una lista blanca, nunca de la petición.

---

# Fase 2

**Estado:** pedida por el usuario el 2026-12-07 ("sigue a la fase 2"), dentro del plan aprobado con la fase 1. Sin tablas, migraciones, permisos ni dependencias nuevas.

## Alcance

8. Ventas por grupo: categoría, marca, laboratorio y municipio de entrega, con la misma métrica, periodo y drill-down que la fase 1.
9. Devoluciones: lo devuelto en notas crédito con devolución emitidas en el periodo, por producto, motivo o cliente.
10. Inventario (foto de hoy): valor de la existencia al costo, dinero en riesgo por vencimiento, productos bajo el mínimo y productos sin movimiento.
11. Compras por proveedor en el periodo.

## Decisiones

| # | Tema | Decisión |
| --- | --- | --- |
| 12 | Permisos | Se reutilizan los existentes, como la tarjeta de precios del inicio (107): grupos y devoluciones con `app.dashboard.sales` (4); inventario con `inventory.stock.view` (400), que ya muestra el costo del lote en Existencias; compras con `purchasing.purchases.view` (300), que ya muestra los totales de las compras. Ninguno pide el permiso 106 |
| 13 | Marca y laboratorio | Los del lote de la línea (DESGLOSE_LOTE_MARCA_REGISTRO) y, sin lote o sin dato, los del producto. Sin ninguno: "Sin marca" / "Sin laboratorio", sin drill-down |
| 14 | Municipio | El de la dirección de entrega de la venta (`cad_id`), con su departamento |
| 15 | Drill-down de un grupo | Grupo → productos → clientes → ventas (decisión 10). Los filtros de grupo (`catId`, `braId`, `labId`, `munId`) valen en todos los endpoints de ventas |
| 16 | Devoluciones | Líneas con `sll_id` de notas crédito emitidas, por **fecha de emisión** de la nota (en las ventas netas restan en el mes de la venta, decisión 2). Valor sin IVA (`bdl_subtotal`). Motivo: el de la nota (`trr_id`). Detalle: las notas, y cada una abre su venta con `sales.sales.view` |
| 17 | Valor del inventario | Existencia de cada lote (suma de movimientos, INV-I1) × su costo promedio de compra (`lotUnitCosts`, el mismo que lleva la venta). Lotes sin costo: se cuentan aparte en unidades |
| 18 | Riesgo por vencimiento | Lotes con existencia por días hasta el vencimiento: vencido, ≤30, 31–90, 91–180, más de 180, sin vencimiento. "Dinero en riesgo" = vencido + por vencer según el parámetro "Meses de aviso de vencimiento" (el mismo umbral de Existencias). Detalle: los lotes del tramo |
| 19 | Bajo el mínimo | Productos con mínimo y lotes cuya existencia total está en el mínimo o debajo (la regla de Existencias); abre Existencias con `?level=LOW` |
| 20 | Sin movimiento | Productos con existencia y ninguna venta despachada en los últimos `days` días (30–365, 90 por defecto), ordenados por el valor detenido. Con permiso 4, cada uno abre sus ventas mes a mes |
| 21 | Compras por proveedor | Compras confirmadas no eliminadas por fecha de factura; valor sin IVA (`pur_subtotal`), unidades de sus líneas. Detalle: las compras del proveedor, y cada una abre su detalle |
| 22 | Detalles de un nivel | Inventario, compras y devoluciones abren un solo nivel: el diálogo vive en el estado de la tarjeta, no en la URL |
| 23 | Periodo y métrica | Pasan al inicio (`DashboardPage`): se muestran si el usuario ve ventas o compras  — **reemplazada por la 24** (fase 3) |

## API nueva o ampliada (`/api/app/dashboard`)

| Ruta | Permiso | Entrada | Salida |
| --- | --- | --- | --- |
| `GET /get_ranking` | 4 | `dimension` también `category`, `brand`, `laboratory`, `municipality`; filtros `catId`, `braId`, `labId`, `munId` (también en `get_monthly` y `pagination_sales`) | Igual que la fase 1; `id` nulo en "Sin marca/laboratorio" |
| `GET /get_returns_summary` | 4 | `from`, `to` | `{ value, units, notesCount }` |
| `GET /get_returns_ranking` | 4 | `from`, `to`, `dimension` (`product`/`reason`/`customer`), `metric`, `limit?` | `{ items: [{ id, code, name, value, units, notesCount }], total, others }` |
| `POST /pagination_returns` | 4 | `from`, `to`, `prdId?`, `trrId?`, `cusId?`, `first`, `rows` | `{ bdoId, number, date, salId, customerName, reasonName, value, units }` |
| `GET /get_inventory_summary` | 400 | — | `{ value, units, uncostedUnits, lotsCount, riskValue, riskUnits, belowMinimum, warningMonths, buckets: [{ key, label, lots, units, value }] }` |
| `POST /pagination_expiry_lots` | 400 | `bucket`, `first`, `rows` | `{ lotId, prdId, productCode, productName, lotNumber, expiryDate, daysToExpiry, quantity, unitCost, value }` |
| `POST /pagination_idle_products` | 400 | `days?`, `first`, `rows` | `{ prdId, code, name, quantity, value, lastSaleDate, daysWithoutSale }` |
| `GET /get_purchases_ranking` | 300 | `from`, `to`, `metric`, `limit?` | `{ items: [{ id, code, name, value, units, purchasesCount }], total: { value, units, purchasesCount }, others }` |
| `POST /pagination_purchases` | 300 | `from`, `to`, `supId?`, `first`, `rows` | `{ purId, number, invoiceNumber, date, supplierName, subtotal, total }` |

## Riesgos de la fase 2

- El inventario se arma en memoria sobre los lotes con existencia (como Existencias): crece con el número de lotes vivos. Deuda si pasa de unos miles.
- Las compras de prueba cargadas (231, "CARGA DE PRUEBA") inflan el ranking de proveedores y el valor del inventario en desarrollo.

# Fase 3: inicio en pestañas (2026-12-11)

Desglose: [`DESGLOSE_TABLERO_TABS`](DESGLOSE_TABLERO_TABS.md).

## Decisiones

| # | Tema | Decisión |
| --- | --- | --- |
| 24 | Periodo | Va en la URL del inicio (`?from=&to=`; por defecto, los últimos 12 meses) y se cambia desde un botón del header que solo aparece en `/dashboard`. Sin selector de métrica: todo se mide por valor |
| 25 | Pestañas | General, Inventario, Clientes y proveedores (`?tab=`). Cada una se ve con algún permiso de lo que contiene; cada tarjeta, con el suyo |
| 26 | Sin tablas en la vista principal | Solo tarjetas y gráficas. Las listas y tablas aparecen en la ventana de detalle al tocar una tarjeta, una barra o un día. Cada gráfica tiene descripción accesible y "Ver lista" (DESIGN_SYSTEM, "Gráficos") |
| 27 | Pestaña General | Producto más vendido y cliente que más compra (abren los 10 primeros con su tendencia frente al periodo anterior), ventas netas, margen bruto (con el permiso 106), promedio por venta, ventas despachadas, venta más grande, compras confirmadas, compra más grande, cuentas de cobro emitidas (vigentes, por fecha de emisión; abre la lista en la ventana con `pagination_documents`, cada una con su PDF y su venta) y dos líneas por día: número de ventas y valor. Un día abre el detalle con el paso `day:` |
| 28 | Pestaña Inventario | El producto más vendido se mide **por unidades** (rotación). Productos sin movimiento: cuenta de 90 días, la ventana deja elegir 30–180 |
| 29 | Pestaña Clientes y proveedores | Mejor cliente, proveedor al que más se compra, devoluciones, clientes que dejaron de comprar (60 días) y productos que subieron de costo; después las gráficas de ventas por mes, por grupo, compras por proveedor y devoluciones |
| 30 | Fecha de las compras | Las compras entran al tablero por el **día de confirmación** (`DATE(pur_confirmed_at)`, UTC como el resto, DEC-009), no por `pur_invoice_date`, que desde la migración 0043 es la fecha de pago. Reemplaza la fecha de la decisión 21 |

## API nueva o ampliada (`/api/app/dashboard`)

| Ruta | Permiso | Entrada | Salida |
| --- | --- | --- | --- |
| `GET /get_ranking` | 4 | `compare?` (`true`/`false`) | Con `compare=true`, además `previous: { from, to, value, units }`, `variationPercent` y en cada renglón `previous` y `trend` (`up`/`down`/`same`/`new`) |
| `GET /get_general` | 4 | `from`, `to` | `{ days: [{ date, salesCount, value, units }], largestSale: { salId, number, date, customerName, value } \| null }` |
| `GET /get_purchases_summary` | 300 | `from`, `to` | `{ purchasesCount, value, largestPurchase: { purId, number, invoiceNumber, supplierName, date, subtotal } \| null }` |
| `GET /get_billing_summary` | 600 | `from`, `to` | `{ issuedCount }` |
