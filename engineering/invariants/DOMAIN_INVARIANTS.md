# Invariantes de dominio

> Plantilla. Se llena con las reglas del negocio que salen de los ADR del dominio. Sugerencia de IDs: `I1`, `I2`… para las de saldo y estructura del núcleo, `DOM-NN` para las demás.

| ID | Invariante | Estado | Mecanismo | Fuente |
| --- | --- | --- | --- | --- |
| INV-I1 | La existencia de un lote (suma de sus movimientos) nunca es negativa | VIGENTE | Anular una compra (`stockLedger.reverseEntries`) y despachar una venta (`stockLedger.removeStock`) verifican la existencia bajo el bloqueo de `PRODUCTO → LOTE`. La existencia no se guarda | [SPEC_COMPRAS](../../docs/specs/SPEC_COMPRAS.md), [SPEC_VENTAS](../../docs/specs/SPEC_VENTAS.md) |
| INV-I2 | Un lote es único por producto y número (el producto sin lote tiene un solo lote sin número) | VIGENTE | `uq_inventory_lots_product_number` sobre `lot_number_key`; se crea bajo el bloqueo del producto | SPEC_COMPRAS |
| INV-I3 | Una compra confirmada o anulada tiene fecha de confirmación; un borrador no | VIGENTE | `ck_purchases_confirmed_at` | SPEC_COMPRAS |
| INV-I4 | Una factura de un proveedor se registra una sola vez entre compras vigentes (no eliminadas ni anuladas) | VIGENTE | `uq_purchases_invoice_active` (columna generada) + verificación en el service | SPEC_COMPRAS |
| INV-I5 | Los totales de la compra son la suma de sus líneas, cada una redondeada una vez | VIGENTE | `purchasesTerms.resolveLines` / `totalsOf` con `money.utils.lineAmounts` (DEC-024) + test; `ck_purchase_lines_values` exige total = subtotal + IVA | SPEC_COMPRAS |
| INV-I6 | Un serial es único por producto entre los no anulados | VIGENTE | `uq_inventory_serials_active` (columna generada) + verificación en `stockLedger.addSerials` | SPEC_COMPRAS |
| INV-I7 | Un código de barras pertenece a un solo producto, y un GTIN se guarda siempre como GTIN-14 con dígito de control válido | VIGENTE | `uq_product_barcodes_code` + `productsTerms.resolveBarcode` (`barcode.utils`) con test | SPEC_COMPRAS |
| INV-V1 | Una venta despachada o anulada tiene fecha de despacho; un borrador no | VIGENTE | `ck_sales_dispatched_at` | [SPEC_VENTAS](../../docs/specs/SPEC_VENTAS.md) |
| INV-V2 | Los totales de la venta son la suma de sus líneas, cada una redondeada una vez | VIGENTE | `salesTerms.resolveLines` / `totalsOf` con `money.utils.lineAmounts` (DEC-024) + test; `ck_sale_lines_values` | SPEC_VENTAS |
| INV-V3 | Una línea de un producto con inventario tiene lote del mismo producto (obligatorio al despachar); un servicio no tiene lote | VIGENTE | `salesTerms.resolveLines` y `assertReadyToDispatch` + test (el tipo de producto no cabe en un `CHECK`) | SPEC_VENTAS |
| INV-V4 | Una venta despachada tiene un movimiento `SALE` por línea de inventario; una anulada, además, su `SALE_CANCEL` | VIGENTE | `stockLedger.removeStock` / `returnStock` dentro de la transacción del despacho y de la anulación + test | SPEC_VENTAS |
| INV-V5 | No se despacha un lote vencido a la fecha de la venta | VIGENTE | `salesTerms.assertReadyToDispatch` bajo el bloqueo + test | SPEC_VENTAS |
| INV-P1 | El precio de venta y el porcentaje de ganancia de un producto solo cambian por su formulario, la confirmación de una compra con precio nuevo o el despacho de una venta con la casilla "Actualizar el precio del producto", y siempre quedan en la bitácora del producto | VIGENTE | `products.service.applySalePrices` (bitácora en la misma transacción, bajo el bloqueo de `PRODUCTO`) + tests; los precios nuevos exigen `admin.products.editPrice` (403) | [SPEC_PRECIO_GANANCIA](../../docs/specs/SPEC_PRECIO_GANANCIA.md) |
| INV-P2 | Un borrador (de compra o de venta) nunca cambia el catálogo | VIGENTE | El cambio solo vive en `confirmPurchase` y `dispatchSale` + tests | SPEC_PRECIO_GANANCIA |
| INV-B1 | Una venta tiene a lo sumo una cuenta de cobro vigente (no anulada); una venta con cuenta vigente no se anula | VIGENTE | `uq_billing_documents_active_sale` (columna generada) + verificación en `issueChargeAccount` (409) y en `cancelSale` dentro de su transacción + tests | [SPEC_COBRO](../../docs/specs/SPEC_COBRO.md) |
| INV-B2 | El número es único por tipo y no se reutiliza: los anulados conservan el suyo; el siguiente es el mayor entre el primero de Parámetros y el último emitido + 1 | VIGENTE | `uq_billing_documents_number` + `documentsTerms.nextNumber` bajo el bloqueo de `PARAMETRO` (fila 17) + tests | SPEC_COBRO |
| INV-B3 | Lo emitido no cambia: copias del emisor, del cliente (con la dirección de la venta) y de las líneas. **Excepción:** el logo, la firma y el QR no se copian; un PDF viejo sale con los vigentes (decisión P4) | VIGENTE | No hay ruta de edición de un emitido; el PDF se arma solo con las copias + test | SPEC_COBRO, [DESGLOSE_COBRO_ETAPA1](../../docs/specs/DESGLOSE_COBRO_ETAPA1.md) |

Las de estructura se listan además en `database/migrations/README.md` con la migración que las declara y se comprueban con el script de verificación de invariantes.
