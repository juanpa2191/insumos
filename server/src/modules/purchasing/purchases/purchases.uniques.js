// Índices UNIQUE de compras, de su catálogo de motivos y del costo por proveedor (DEC-036).
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: { uq_purchases_invoice_active: "Esa factura de ese proveedor ya está registrada." },
  internal: [
    "uq_purchases_idempotency_key",
    "uq_purchase_lines_order",
    "uq_purchase_line_serials_serial",
    "uq_purchase_status_history_idempotency_key",
    "uq_transition_reasons_scope_key",
    "uq_supplier_products_supplier_product",
  ],
});
