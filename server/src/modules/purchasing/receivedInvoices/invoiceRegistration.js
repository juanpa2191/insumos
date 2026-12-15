// Transición `register` de la factura recibida: la escribe save_purchase con su tx, con FACTURA_RECIBIDA ya
// bloqueada (SPEC_FACTURAS_CORREO; CROSS_MODULE_OPERATION). Si la compra no se guarda, la factura sigue
// por verificar.
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { notFound } from "../../../common/utils/httpError.utils.js";
import { assertTransition, historyRow, MESSAGES, STATES } from "./receivedInvoicesTerms.js";

/** 404 si no existe; 409 si alguien ya la registró o la descartó. */
export const assertInvoicePending = async (tx, rinId) => {
  const row = await tx.tbl_received_invoices.findUnique({ where: { rin_id: rinId }, select: { rin_state: true } });
  if (!row) throw notFound(MESSAGES.notFound);
  assertTransition("register", row.rin_state);
};

export const markInvoiceRegistered = async (tx, { rinId, purId, ctx }) => {
  await tx.tbl_received_invoices.update({ where: { rin_id: rinId }, data: { rin_state: STATES.REGISTERED, pur_id: purId, rin_update_by: ctx.useId } });
  await tx.tbl_received_invoice_status_history.create({ data: historyRow({ rinId, action: "register", from: STATES.PENDING, ctx }) });
  await writeAudit(tx, {
    entity: AUDIT_ENTITIES.RECEIVED_INVOICE,
    recordId: rinId,
    operation: AUDIT_OPERATIONS.REGISTER,
    ctx,
    changes: [
      { field: "rin_state", oldValue: STATES.PENDING, newValue: STATES.REGISTERED },
      { field: "pur_id", oldValue: null, newValue: purId },
    ],
  });
};
