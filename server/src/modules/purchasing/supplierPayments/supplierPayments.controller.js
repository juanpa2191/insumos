import * as attachments from "./paymentAttachments.service.js";
import * as payables from "./payableInvoices.service.js";
import * as service from "./supplierPayments.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { sendExport } from "../../../common/services/export.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
const handle = (work, status = 200) => async (req, res, next) => {
  try {
    return res.status(status).json(await work(req));
  } catch (err) {
    return next(err);
  }
};

const keyOf = (req) => req.get(IDEMPOTENCY_HEADER) || null;

export const paginationPayableInvoicesController = handle((req) => payables.paginationPayableInvoices(req.body));
export const paginationSupplierBalancesController = handle((req) => payables.paginationSupplierBalances(req.body));
export const getPayableSuppliersController = handle(() => payables.getPayableSuppliers());
export const getOpenInvoicesController = handle((req) => payables.getOpenInvoices({ supId: req.query.supId }));

export const paginationSupplierPaymentsController = handle((req) => service.paginationSupplierPayments(req.body));
export const getSupplierPaymentController = handle((req) => service.getSupplierPayment({ spmId: req.query.spmId }));
export const getInvoicePaymentsController = handle((req) => service.getInvoicePayments({ purId: req.query.purId }));
export const getCancelReasonsController = handle(() => service.getCancelReasons());
export const calculateSupplierPaymentController = handle((req) => service.calculateSupplierPayment({ invoices: req.body.invoices }));

export const exportSupplierPaymentsController = async (req, res, next) => {
  try {
    return sendExport(res, await service.exportSupplierPayments(req.body));
  } catch (err) {
    return next(err);
  }
};

export const saveSupplierPaymentController = handle((req) => {
  const { supId, date, method, reference, notes, invoices } = req.body;
  const input = { supId, date, method, reference, notes, invoices: invoices.map(({ purId, amount }) => ({ purId, amount })) };
  return service.saveSupplierPayment({ input, ctx: auditContext(req), idempotencyKey: keyOf(req) });
}, 201);

export const cancelSupplierPaymentController = handle((req) =>
  service.cancelSupplierPayment({
    spmId: req.body.spmId,
    trrId: req.body.trrId,
    observation: req.body.observation || null,
    ctx: auditContext(req),
    idempotencyKey: keyOf(req),
  })
);

export const uploadPaymentAttachmentController = handle(
  (req) => attachments.uploadPaymentAttachment({ spmId: req.query.spmId, name: req.query.name ?? null, buffer: req.body, ctx: auditContext(req), idempotencyKey: keyOf(req) }),
  201
);

export const deletePaymentAttachmentController = handle((req) => attachments.deletePaymentAttachment({ spfId: req.body.spfId, ctx: auditContext(req) }));

/** Siempre como descarga: la pantalla muestra la imagen desde el blob; un PDF ajeno nunca se abre en el sitio. */
export const getPaymentAttachmentController = async (req, res, next) => {
  try {
    const { buffer, mime, fileName } = await attachments.getPaymentAttachment({ spfId: req.query.spfId });
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName.replace(/[^\x20-\x7e]/g, "_")}"`);
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).send(buffer);
  } catch (err) {
    return next(err);
  }
};
