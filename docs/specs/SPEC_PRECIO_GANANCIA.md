# Spec — Precio de venta y porcentaje de ganancia desde la compra y la venta

**Estado:** aprobada (2026-12-02), [desglose](DESGLOSE_PRECIO_GANANCIA.md) · **Fecha:** 2026-12-02 · **Módulos:** `admin/products`, `purchasing/purchases`, `sales/sales`

## Problema

El precio de venta del producto (`prd_sale_price`) se mantiene a mano en el catálogo. Cuando sube el costo de compra, nadie lo ve a tiempo y la venta propone un precio viejo. Caso real: el producto 35 (N-acetilcisteína 300 mg) se compró a $50.000 y se vendió a $48.500, el precio del catálogo.

El cliente, además, fija sus precios con un **porcentaje de ganancia** por producto.

## Comportamiento deseado

1. **En cada línea de la compra**, junto al costo:
   - El **precio de venta actual** del producto, visible para todos.
   - Con el permiso nuevo, dos cajas **bidireccionales**: **% de ganancia** y **precio de venta**.
     - Si se cambia el porcentaje, se recalcula el precio.
     - Si se cambia el precio, se recalcula el porcentaje.
   - Las cajas empiezan vacías (vacío = el producto no cambia). Arriba se ven el precio y el porcentaje guardados en el producto y, con el permiso, cuánto gana ese precio sobre el costo de la línea.
   - Un aviso cuando el precio queda **por debajo del costo** (porcentaje negativo).
2. **Al confirmar la compra**, el precio y el porcentaje de cada línea que los cambió pasan al producto. Un borrador que no se confirma no cambia el catálogo.
3. **En cada línea de la venta**:
   - Las mismas dos cajas, calculadas sobre el **costo del lote** que sale.
   - Un aviso si el precio queda por debajo del costo.
   - La casilla **"Actualizar el precio del producto"**. Si está marcada, al despachar el precio y el porcentaje de la línea pasan al producto. Sin marcar, el precio es solo de esa venta (un descuento puntual).
4. **Permiso nuevo**: sin él, la compra y la venta no muestran las cajas de ganancia ni el costo del lote, y el servidor rechaza un precio nuevo para el producto.

## Decisiones (tomadas con el usuario el 2026-12-02)

| # | Decisión |
| --- | --- |
| 1 | **Ganancia sobre el costo:** `precio = costo × (1 + % / 100)`. Costo $50.000 con 20 % → $60.000 |
| 2 | En la compra, el precio y el porcentaje pasan al producto **al confirmar** |
| 3 | El precio que sale del porcentaje se redondea **a peso entero** (medio hacia arriba) |
| 4 | En la venta, el precio de la línea pasa al producto **solo si se marca la casilla**, y al despachar |
| 5 | Un permiso propio |

### Decisiones del planificador (a confirmar en la aprobación)

| # | Decisión | Por qué |
| --- | --- | --- |
| 6 | **El costo es sin IVA:** en la compra, el costo unitario de la línea; en la venta, el costo promedio del lote (`lotUnitCosts`, el mismo de `sll_unit_cost`) | Es el costo del kardex. Hoy los medicamentos van sin IVA, así que casi siempre coincide con lo pagado |
| 7 | **Porcentaje con 2 decimales**, entre −99,99 y 999,99 (`DECIMAL(5,2)`, DEC-024) | Un precio escrito a mano da un porcentaje con decimales: costo $33.333 a $40.000 → 20,00 % |
| 8 | **El porcentaje escrito se guarda tal cual** y el precio se redondea. **Un precio escrito se guarda tal cual** y el porcentaje se deriva y se redondea a 2 decimales | La caja que el usuario tocó manda |
| 9 | **Costo 0 o vacío:** no hay porcentaje (la caja se deshabilita) y solo se puede escribir el precio | No se divide por cero |
| 10 | **Dos líneas del mismo producto con precios nuevos distintos** en la misma compra, o en la misma venta: 400 "{producto} tiene dos precios de venta distintos." | El producto tiene un solo precio |
| 11 | **El cálculo lo hace el servidor** (DEC-024: el cliente no calcula importes), con un endpoint de vista previa llamado 300 ms después de escribir | Una sola regla de redondeo, en `money.utils` |
| 12 | **Al confirmar o despachar, el último gana:** si otro usuario cambió el precio del producto después de guardar el borrador, la confirmación lo reemplaza, y la bitácora del producto muestra el antes y el después | El producto ya está bloqueado (`PRODUCTO`) en la confirmación y en el despacho; no hace falta un bloqueo nuevo |
| 13 | El formulario del producto muestra y edita el porcentaje guardado, sin calcularlo (no tiene un costo único) | El porcentaje es la referencia del producto; el precio sigue siendo el del catálogo |

## Base de datos (migración `0028_create_sale_price_margin.sql`)

| Tabla | Columna nueva | Tipo |
| --- | --- | --- |
| `tbl_products` | `prd_profit_percent` | `DECIMAL(5,2) NULL`: porcentaje de ganancia de referencia |
| `tbl_purchase_lines` | `pul_new_sale_price` | `DECIMAL(18,2) NULL`: precio que pasa al producto al confirmar (`NULL` = no cambia) |
| `tbl_purchase_lines` | `pul_new_profit_percent` | `DECIMAL(5,2) NULL` |
| `tbl_sale_lines` | `sll_update_product_price` | `TINYINT(1) NOT NULL DEFAULT 0` |
| `tbl_sale_lines` | `sll_profit_percent` | `DECIMAL(5,2) NULL`: porcentaje que pasa al producto con la casilla |

Restricciones `CHECK`:

- `ck_products_profit_percent`: entre −99,99 y 999,99.
- `ck_purchase_lines_new_price`: precio ≥ 0, y porcentaje solo si hay precio.
- `ck_sale_lines_profit_percent`: rango del porcentaje.

## Permiso (migración `0029_seed_price_permission.sql`)

`per_id` 106, página 101 (Productos): `admin.products.editPrice`, "Cambiar precio de venta y ganancia". Se asigna al Administrador.

## API

| Endpoint | Permiso | Qué hace |
| --- | --- | --- |
| `POST /api/admin/products/calculate_sale_price` | `admin.products.editPrice` | Vista previa. Con `{ cost, percent }` devuelve `{ price, percent }`, con el precio redondeado a peso. Con `{ cost, price }` devuelve el porcentaje con 2 decimales. Sin costo, solo el precio |
| `get_purchase` / `save_purchase` | Los de compras | La línea lleva `currentSalePrice` y `currentProfitPercent` (lectura) y `newSalePrice` y `newProfitPercent` (escritura). Escribirlos sin `admin.products.editPrice` da 403 |
| `confirm_purchase` | `purchasing.purchases.confirm` | Por cada línea con `pul_new_sale_price`, actualiza `prd_sale_price` y `prd_profit_percent` en la misma transacción, con bitácora `UPDATE` del producto |
| `get_available_lots` | Ver ventas | Cada lote trae `unitCost`, solo si el usuario tiene `admin.products.editPrice` |
| `save_sale` | Los de ventas | La línea lleva `updateProductPrice` y `profitPercent`. Marcar la casilla sin el permiso da 403 |
| `dispatch_sale` | `sales.sales.dispatch` | Por cada línea marcada: el precio de la línea y su porcentaje, recalculado sobre el costo real del lote al despachar, pasan al producto. Misma transacción, con bitácora |

## Pantallas

- **Compra (línea):**
  - Debajo del costo, "Precio actual $48.500 · 3 % por debajo del costo" (en rojo si es negativo).
  - Con el permiso, las cajas "% ganancia" y "Precio de venta" lado a lado.
  - En el teléfono, la tarjeta suma una fila con las dos cajas.
- **Venta (línea):**
  - Columnas "% ganancia" (sobre el costo del lote, solo con el permiso) y "Precio unitario". El precio unitario ya existe y ahora es bidireccional con el porcentaje.
  - Debajo del precio, la casilla "Actualizar el precio del producto".
  - El aviso "Por debajo del costo ($50.000)" aparece en rojo.
- **Producto:** el campo "% de ganancia de referencia" junto al precio.

## Invariantes

| ID | Invariante | Mecanismo |
| --- | --- | --- |
| INV-P1 | El precio de venta de un producto solo cambia por su formulario, la confirmación de una compra o el despacho de una venta con la casilla, y siempre con bitácora | Services + test |
| INV-P2 | Un borrador (de compra o de venta) nunca cambia el catálogo | El cambio solo vive en `confirm` y `dispatch` + test |

## Riesgos

- Un precio nuevo pisa uno que otro usuario acababa de poner (decisión 12); queda en la bitácora.
- Ver el costo del lote en la venta es información sensible. Por eso va detrás del permiso.
- **Anular** la compra o la venta **no devuelve** el precio anterior del producto: el cambio ya ocurrió y queda en la bitácora; se corrige desde el formulario del producto.

## Notas de implementación (2026-12-02)

- `money.utils`: `priceFromMarkup`, `markupFromPrice`, `isProfitPercentInRange`, `PROFIT_PERCENT_PATTERN`. Reglas puras en `admin/products/productPricing.js`; la escritura con bitácora, `products.service.applySalePrices`; el permiso, `canEditSalePrice` (lo consulta el controller y lo pasa al service).
- Compra editada sin el permiso: las líneas conservan el precio nuevo que el borrador ya tenía para su producto.
- Venta: el porcentaje de la línea se llena al aparecer (precio sobre el costo del lote). Al partir una línea entre lotes, la casilla pasa a las nuevas.
- Los selectores de producto (`get_products_select`, `get_product_by_barcode`) traen `salePrice` y `profitPercent`; la línea de venta trae `currentSalePrice`.
- Cliente: `views/admin/products/components/SalePriceInputs.jsx` (`ProfitPercentField`, `SalePriceField`) y `hooks/useMarkupOf.js`. `DecimalField` ganó `onUserChange`.

## Tests

- `money.utils`: precio desde el porcentaje (redondeo a peso, medio hacia arriba) y porcentaje desde el precio (2 decimales, negativo, costo 0).
- Compras: guardar con precio nuevo sin permiso (403) y con permiso; dos precios distintos del mismo producto (400); confirmar actualiza el producto y escribe la bitácora; eliminar el borrador no lo cambia.
- Ventas: la casilla sin permiso (403); despachar con la casilla actualiza el producto; sin la casilla no; dos líneas con precios distintos (400).
- En vivo: el caso del producto 35, a 360/390 px.

## Documentación a actualizar

`PROJECT_STATE`, `DOMAIN_INVARIANTS` (INV-P1 e INV-P2), `migrations/README` (los `CHECK` nuevos), `SPEC_COMPRAS` y `SPEC_VENTAS` (las columnas de las líneas).
