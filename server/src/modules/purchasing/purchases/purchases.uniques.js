// Índices UNIQUE de compras, de su catálogo de motivos, del costo por proveedor y de la memoria del
// lector de facturas (DEC-036). La memoria se escribe con upsert: su UNIQUE nunca llega al usuario.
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
    "uq_supplier_product_aliases_key",
  ],
});
