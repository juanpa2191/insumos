// Índices UNIQUE de las facturas recibidas por correo (DEC-036). Los escribe el sistema: ninguno sale de
// algo que el usuario digite.
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  internal: ["uq_invoice_mails_uid", "uq_received_invoices_cufe", "uq_received_invoices_purchase", "uq_received_invoice_history_idempotency_key"],
});
