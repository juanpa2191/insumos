# Spec — Historial de precios de los productos

**Estado:** aprobada (2026-12-02), [desglose](DESGLOSE_HISTORIAL_PRECIOS.md) · **Fecha:** 2026-12-02 · **Módulos:** `admin/products` (consulta), `views/dashboard` (inicio)

## Problema

No se ve cómo ha subido o bajado lo que cuesta comprar un producto ni su precio de venta. La compra solo propone el **último** costo por proveedor (`tbl_supplier_products`), y los cambios del precio de venta están en la bitácora, que nadie consulta.

## Lo que ya existe (no se crea una tabla)

| Dato | Dónde está | CONFIRMADO |
| --- | --- | --- |
| Costo de cada compra | `tbl_purchase_lines.pul_unit_cost` (sin IVA) de las compras `CONFIRMED`, con `pur_invoice_date`, proveedor y factura | Sí |
| Cambios del precio de venta | `tbl_audit_log` con `aud_entity = 'PRODUCTO'` y `aud_field` `prd_sale_price` / `prd_profit_percent`, con fecha, usuario y `aud_operation_id` | Sí |
| Origen del cambio | La confirmación de la compra y el despacho de la venta escriben su bitácora con el **mismo** `aud_operation_id` que el cambio del producto (SPEC_PRECIO_GANANCIA) | Sí |

Por eso es una **consulta de solo lectura**: sin migración de tablas, sin cambios en compras ni ventas.

## Decisiones (tomadas con el usuario el 2026-12-02)

| # | Decisión |
| --- | --- |
| 1 | El historial muestra **costo de compra y precio de venta** |
| 2 | Se abre desde el **listado de productos** (acción "Historial de precios") y desde el **inicio (dashboard)**, que lista los productos comprados con su variación |
| 3 | **Permiso nuevo** "Ver historial de precios" (`admin.products.priceHistory`), asignado al Administrador |

### Decisiones del planificador (a confirmar en la aprobación)

| # | Decisión | Por qué |
| --- | --- | --- |
| 4 | Solo cuentan las compras **confirmadas**; una anulada sale del historial | Su costo nunca entró al inventario |
| 5 | Si una compra trae el producto en varias líneas (lotes) con costos distintos, el costo de esa compra es el **promedio ponderado** por cantidad (`money.utils.weightedUnitCost`) | Una compra, un punto del historial |
| 6 | **Variación** = costo de esta compra frente a la compra anterior del mismo producto (de cualquier proveedor), en %, con 2 decimales, calculada por el servidor (DEC-024) | Es lo que el usuario quiere ver: cuánto subió o bajó |
| 7 | **Origen** del cambio de precio de venta: "Producto" (formulario), "Compra C-000004" o "Venta V-000003", leído por `aud_operation_id` | Saber por qué cambió |
| 8 | **Sin gráfica** en esta entrega: tablas con flechas ↑ ↓ y colores. Una gráfica necesita una dependencia nueva (`@mui/x-charts`) y se propone aparte | Sin dependencia nueva (approval gate) |
| 9 | El listado del inicio se calcula en memoria sobre los productos con compras confirmadas (hoy, cientos) y se pagina de a 10 | Simple a esta escala; queda en la deuda si crece |
| 10 | Historial de un producto: las **últimas 100** compras y los **últimos 100** cambios de precio | Tope fijo (DEC-013) |

## Permiso (migración `0030_seed_price_history_permission.sql`)

`per_id` 107, página 101 (Productos): `admin.products.priceHistory`, "Ver historial de precios". Se asigna al Administrador. Solo semilla: ninguna tabla cambia.

## API (`/api/admin/products`, permiso `admin.products.priceHistory`)

| Endpoint | Qué devuelve |
| --- | --- |
| `GET /get_price_history?prdId=` | `product` (código, nombre, precio de venta y % actuales) · `purchases`: por compra confirmada, la más reciente primero: `purId`, `number`, `invoiceDate`, `invoiceNumber`, `supplierName`, `quantity`, `unitCost`, `variationPercent` (frente a la anterior; nulo en la primera) · `salePrices`: por cambio, `date`, `oldPrice`, `newPrice`, `oldPercent`, `newPercent`, `userName`, `source` |
| `POST /pagination_price_changes` | Productos con al menos una compra confirmada: código, nombre, último costo, costo anterior, `variationPercent`, fecha y proveedor de la última compra, precio de venta actual y su % sobre el último costo. Filtros: `search` (código o nombre), `trend` (`UP`, `DOWN`, `SAME`). Orden: la última compra primero. Paginado (10 por página en el inicio) |

## Pantallas

- **Productos:** acción "Historial de precios" en cada fila (con el permiso). Abre el diálogo.
- **Diálogo "Historial de precios"** (pantalla completa en el teléfono):
  - Encabezado: precio de venta actual, % de ganancia y último costo.
  - Pestaña **Costo de compra**: fecha, proveedor, factura, cantidad, costo y la variación (↑ en rojo si subió, ↓ en verde si bajó).
  - Pestaña **Precio de venta**: fecha, antes → después, %, origen y usuario.
  - En el teléfono, tarjetas en lugar de tabla.
- **Inicio:** con el permiso, debajo de los accesos, la tarjeta **"Variación de precios"**:
  - Buscador y filtro subió / bajó / igual.
  - Cada producto con el último costo, la variación y el precio de venta actual.
  - Tocar un producto abre el mismo diálogo.

## Invariantes

No agrega invariantes nuevas: es una consulta. Se apoya en INV-P1 (todo cambio del precio de venta queda en la bitácora).

## Riesgos

- Los cambios de precio anteriores a SPEC_PRECIO_GANANCIA (hechos desde el formulario) sí están en la bitácora; los precios cargados por el script del portafolio también, como creación del producto.
- El costo es información sensible: va solo con el permiso nuevo.

## Tests

- Service: el ponderado por compra, la variación (sube, baja, primera compra nula), las compras anuladas excluidas, el origen del cambio por `aud_operation_id`, el filtro `trend` y la paginación.
- En vivo: el producto 35 con sus compras, a 360/390 px en el navegador.

## Documentación a actualizar

`PROJECT_STATE`, `migrations/README` (0030), `TECHNICAL_DEBT` (listado en memoria, gráfica pendiente).
