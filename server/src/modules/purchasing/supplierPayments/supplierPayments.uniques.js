// Índices UNIQUE de los pagos a proveedores (DEC-036). Una factura repetida en el mismo pago se rechaza
// antes, en supplierPaymentsTerms.js.
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: { uq_supplier_payment_invoices_purchase: "Una factura está dos veces en el pago." },
  internal: ["uq_supplier_payments_idempotency_key", "uq_supplier_payment_attachments_idempotency_key", "uq_supplier_payment_history_idempotency_key"],
});
