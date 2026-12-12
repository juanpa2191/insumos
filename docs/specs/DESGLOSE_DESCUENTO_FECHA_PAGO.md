# Desglose en tareas: descuentos de la compra y fecha de pago (etapa 1)

**Propuesta aprobada:** etapa 1 de [`SPEC_LECTURA_FACTURAS`](SPEC_LECTURA_FACTURAS.md) ("Descuentos" y "Fecha de pago"), aprobada por el usuario el 2026-12-11. No depende del lector de facturas.
**Clasificación:** cambio en un workflow existente (compras, nivel 3) que toca BD, servidor y cliente. Sin permisos nuevos (los de compras, 300–303).

## Decisiones (las toma quien planifica)

| Tema | Decisión |
| --- | --- |
| Descuento del producto | `discountPercent` por línea, de 0 a menos de 100, con hasta 2 decimales. Vacío = 0. Baja la base del IVA |
| Descuento de la compra | `discountPercent` en el encabezado, de 0 a menos de 100. Vacío = 0. **No** baja el IVA |
| Cálculo de la línea (servidor, DEC-024) | `bruto = cantidad × costo` (exacto); `pul_discount = redondear(bruto × %línea / 100)`; `pul_subtotal = bruto − pul_discount`; `pul_vat = redondear(pul_subtotal × tarifa / 100)`; `pul_purchase_discount` = su parte del descuento de la compra; `pul_total = pul_subtotal − pul_purchase_discount + pul_vat`; `pul_net_unit_cost = redondear((pul_subtotal − pul_purchase_discount) / cantidad)` |
| Descuento de la compra por producto | `pul_purchase_discount = min(redondear a pesos enteros(pul_subtotal × %compra / 100), pul_subtotal)` y `pur_discount = Σ pul_purchase_discount` (INV-I5). Decisión del usuario, 2026-12-11: el descuento de la compra se hace por producto, no sobre el total, y en pesos enteros |
| Totales de la compra | `pur_subtotal = Σ pul_subtotal` (ya con el descuento de cada producto); `pur_discount = Σ pul_purchase_discount`; `pur_vat = Σ pul_vat`; `pur_total = Σ pul_total` |
| Costo que entra al inventario | `pul_net_unit_cost` (con los dos descuentos, sin IVA): movimiento `PURCHASE` del kardex, historial de precios y ganancia de la línea |
| Último costo por proveedor | Guarda `pul_unit_cost` (antes de descuentos) y `spr_last_discount_percent = pul_discount_percent`; se proponen los dos en la próxima compra |
| Fecha de pago | La columna `pur_invoice_date` y el campo `invoiceDate` de la API **no cambian de nombre**; cambian las etiquetas y los mensajes a "fecha de pago". En una compra nueva empieza vacía. Obligatoria y no futura (ya lo era) |
| Compras existentes | Quedan con 0 % y `pul_net_unit_cost = pul_unit_cost`: ningún costo ni total cambia |
| Aviso | Si hay descuento de producto en alguna línea y además descuento de la compra, la pantalla muestra: "Esta compra tiene descuentos por producto y uno de la compra: se aplican los dos." |

Mensajes del servidor (400):

- `El descuento de la compra debe ser menor que 100 %.`
- `El descuento de ${código} debe ser menor que 100 %.`
- `La fecha de pago es requerida.` / `La fecha de pago no puede ser futura.`
- Forma del porcentaje: `El descuento debe ser un número con hasta 2 decimales.`

Número de migración: **0043**. El stash "Inventario inicial + pagos y cartera" usa 0043–0046: al recuperarlo, sus migraciones se renumeran a partir de 0044.

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migración 0043 y `db pull` | — | BD |
| 2 | Funciones de importes con descuento en `money.utils.js` | — | Servidor |
| 3 | Reglas y validación de la compra con descuentos | 1, 2 | Servidor |
| 4 | Service: guardar, mostrar, confirmar, anular, exportar | 3 | Servidor |
| 5 | Historial de precios con el costo neto | 1 | Servidor |
| 6 | Pantalla: encabezado, líneas, detalle y listado | 4 | Cliente |
| 7 | Documentación | 6 | Docs |

---

## Tarea 1 — Crear la migración 0043

| | |
| --- | --- |
| **Objetivo** | Las columnas de descuento existen, con sus CHECK, y Prisma las conoce |
| **Archivos** | `database/migrations/0043_add_purchase_discounts.sql` (nuevo), `database/migrations/README.md` (invariantes INV-D21 y una nueva INV-D40), `server/prisma/schema.prisma` (con `db pull`) |
| **Copiar la forma de** | `database/migrations/0041_add_lot_identity.sql` (encabezado de comentarios) |
| **Reglas** | [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md), DEC-024 |

Datos concretos:

- `tbl_purchases`: `pur_discount_percent decimal(5,2) NOT NULL DEFAULT 0` y `pur_discount decimal(18,2) NOT NULL DEFAULT 0`, después de `pur_subtotal`; comentario en `pur_invoice_date`: "Fecha de pago (en pantalla). Conserva el nombre de la columna". CHECK `ck_purchases_discount`: porcentaje ≥ 0 y < 100, `pur_discount` ≥ 0.
- `tbl_purchase_lines`: `pul_discount_percent decimal(5,2) NOT NULL DEFAULT 0` y `pul_discount decimal(18,2) NOT NULL DEFAULT 0` después de `pul_unit_cost`; `pul_purchase_discount decimal(18,2) NOT NULL DEFAULT 0` después de `pul_subtotal`; `pul_net_unit_cost decimal(18,2)` que toma `pul_unit_cost` en las líneas existentes y después queda `NOT NULL`.
- Reemplazar `ck_purchase_lines_values` por la misma regla más: porcentaje ≥ 0 y < 100, `pul_discount` ≥ 0, `pul_subtotal = pul_quantity * pul_unit_cost - pul_discount`, `0 <= pul_purchase_discount <= pul_subtotal`, `pul_net_unit_cost` ≥ 0 y `pul_total = pul_subtotal - pul_purchase_discount + pul_vat`.
- `tbl_supplier_products`: `spr_last_discount_percent decimal(5,2) NOT NULL DEFAULT 0` después de `spr_last_unit_cost`.

**Aceptación:** el servidor arranca y aplica 0043; `npx prisma db pull` y `npx prisma generate` sin errores; una línea con `pul_total` distinto de la regla es rechazada por MySQL.

## Tarea 2 — Importes con descuento en `money.utils.js`

| | |
| --- | --- |
| **Objetivo** | Funciones puras que calculan la línea con descuento y redondean a pesos |
| **Archivos** | `server/src/common/utils/money.utils.js`, `server/test/common/utils/money.utils.test.js` |
| **No tocar** | `lineAmounts` (la usan ventas y cobro) |

- `discountedLineAmounts(quantity, unitCost, discountPercent, vatRate)` → `{ gross, discount, subtotal, vat }` (Decimal), con las reglas de "Decisiones".
- `toPesos(value)` → Decimal redondeado a pesos enteros, medio hacia arriba. (Reemplaza a `allocateMoney`, que se quitó cuando el descuento pasó a calcularse por producto.)
- `isDiscountPercentInRange(value)` → porcentaje ≥ 0 y < 100.

**Aceptación:** tests de los tres, incluido el ejemplo FRE 72397 (7 % por producto: 14.537,60 → 14.538 y 3.262; total 17.800) y `toPesos` (10,49 → 10; 10,50 → 11).

## Tarea 3 — Reglas y validación de la compra

| | |
| --- | --- |
| **Archivos** | `purchasesTerms.js`, `purchases.validation.js`, `server/test/modules/purchasing/purchases/purchasesTerms.test.js` (o el test existente del módulo) |

- `resolveHeader`: lee `discountPercent` (vacío = 0), lo valida en rango y devuelve `pur_discount_percent`. Mensajes de fecha de pago.
- `resolveLines(lines, productsById, purchaseDiscountPercent)`: calcula cada línea con `discountedLineAmounts`, calcula el descuento de la compra de cada línea en pesos enteros (sin pasar del subtotal) y llena `pul_discount_percent`, `pul_discount`, `pul_purchase_discount`, `pul_net_unit_cost`. `totalsOf` devuelve también `pur_discount`.
- `previewAmounts(lines, discountPercent)`: por línea `discount`, `subtotal`, `purchaseDiscount`, `vat`, `total`, `netUnitCost`; totales `subtotal`, `discount`, `vat`, `total`.
- `linesText`: agrega `dcto X%` si la línea tiene descuento. 
- Validación: `discountPercent` y `lines.*.discountPercent` opcionales con `PERCENT_PATTERN` en el guardado y en `calculatePurchaseSchema`; mensaje de forma de "Decisiones".

**Aceptación:** tests de un descuento de 100 (400), de la suma exacta de `pul_purchase_discount`, del costo neto y de una compra sin descuentos con los mismos importes de antes.

## Tarea 4 — Service de compras

| | |
| --- | --- |
| **Archivos** | `purchases.service.js`, `purchases.controller.js` (pasar los porcentajes a `calculatePurchase`), tests del service |

- Guardar: `pur_discount_percent` y los totales con `pur_discount`; `AUDITED_FIELDS` y `auditView` con los dos campos.
- DTO: `discountPercent`, `discount` en la compra; `discountPercent`, `discount`, `purchaseDiscount`, `netUnitCost` en la línea.
- Confirmar: el movimiento `PURCHASE` usa `pul_net_unit_cost`. `updateSupplierCosts` y `recalculateSupplierCosts` guardan también `spr_last_discount_percent`.
- `getSupplierProductCost` devuelve `discountPercent` (el guardado o `"0.00"`).
- Exportación: columna "Descuento" en el listado; "% dcto.", "Descuento", "Dcto. compra" y "Costo neto" en el detalle; "Fecha factura" pasa a "Fecha de pago".

**Aceptación:** prueba en vivo: compra con 5 % en una línea y 7 % de compra, confirmar, el kardex muestra el costo neto, anular la devuelve, el reintento idempotente no duplica.

## Tarea 5 — Historial de precios

`server/src/modules/admin/products/productPriceHistory.js`: el costo de cada compra es `pul_net_unit_cost`. Ajustar su test.

## Tarea 6 — Pantalla de compras

| | |
| --- | --- |
| **Archivos** | `client/src/views/purchasing/purchases/`: `PurchaseDialog.jsx`, `PurchaseLines.jsx`, `PurchaseLinesPreview.jsx`, `PurchaseDetailDialog.jsx`, `PurchasePage.jsx`, `purchaseOptions.js` |
| **Reglas** | [`FRONTEND_STANDARD`](../../engineering/standards/FRONTEND_STANDARD.md), DEC-024 (la pantalla no calcula importes: los pide a `calculate_purchase`), móvil primero 360/390 px |

- Encabezado: "Fecha de pago" (vacía al crear) y "Descuento de la compra (%)" con `PercentField`.
- Línea: "% dcto." con `PercentField` (propuesto del último costo del proveedor) y, de la vista previa, "Descontado" y "Total con descuento".
- La ganancia de la línea usa `netUnitCost` de la vista previa.
- Totales: Subtotal, Descuento de la compra (si > 0), IVA, Total. El aviso de los dos descuentos.
- Detalle y listado: "Fecha de pago"; en el detalle, el descuento de cada línea y el de la compra.

**Aceptación:** lint y build; en el navegador a 360/390 px se crea una compra con los dos descuentos y los importes coinciden con los del servidor.

## Tarea 7 — Documentación

`SPEC_COMPRAS` (descuentos y fecha de pago), `PROJECT_STATE`, `SPEC_LECTURA_FACTURAS` (etapa 1 construida).
