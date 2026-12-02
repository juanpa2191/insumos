# Invariantes de dominio

> Plantilla. Se llena con las reglas del negocio que salen de los ADR del dominio. Sugerencia de IDs: `I1`, `I2`… para las de saldo y estructura del núcleo, `DOM-NN` para las demás.

| ID | Invariante | Estado | Mecanismo | Fuente |
| --- | --- | --- | --- | --- |
| INV-I1 | La existencia de un lote (suma de sus movimientos) nunca es negativa | VIGENTE | Anular una compra verifica la existencia bajo el bloqueo de `PRODUCTO → LOTE` (`stockLedger.reverseEntries`); las ventas lo harán igual. La existencia no se guarda | [SPEC_COMPRAS](../../docs/specs/SPEC_COMPRAS.md) |
| INV-I2 | Un lote es único por producto y número (el producto sin lote tiene un solo lote sin número) | VIGENTE | `uq_inventory_lots_product_number` sobre `lot_number_key`; se crea bajo el bloqueo del producto | SPEC_COMPRAS |
| INV-I3 | Una compra confirmada o anulada tiene fecha de confirmación; un borrador no | VIGENTE | `ck_purchases_confirmed_at` | SPEC_COMPRAS |
| INV-I4 | Una factura de un proveedor se registra una sola vez entre compras vigentes (no eliminadas ni anuladas) | VIGENTE | `uq_purchases_invoice_active` (columna generada) + verificación en el service | SPEC_COMPRAS |
| INV-I5 | Los totales de la compra son la suma de sus líneas, cada una redondeada una vez | VIGENTE | `purchasesTerms.resolveLines` / `totalsOf` con `money.utils.lineAmounts` (DEC-024) + test; `ck_purchase_lines_values` exige total = subtotal + IVA | SPEC_COMPRAS |
| INV-I6 | Un serial es único por producto entre los no anulados | VIGENTE | `uq_inventory_serials_active` (columna generada) + verificación en `stockLedger.addSerials` | SPEC_COMPRAS |
| INV-I7 | Un código de barras pertenece a un solo producto, y un GTIN se guarda siempre como GTIN-14 con dígito de control válido | VIGENTE | `uq_product_barcodes_code` + `productsTerms.resolveBarcode` (`barcode.utils`) con test | SPEC_COMPRAS |

Las de estructura se listan además en `database/migrations/README.md` con la migración que las declara y se comprueban con el script de verificación de invariantes.
