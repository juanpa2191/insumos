import * as service from "./receivedInvoices.service.js";
import { checkMailNow, getMailStatus } from "./invoiceMail.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
const handle = (work) => async (req, res, next) => {
  try {
    return res.status(200).json(await work(req));
  } catch (err) {
    return next(err);
  }
};

const keyOf = (req) => req.get(IDEMPOTENCY_HEADER) || null;

export const paginationReceivedInvoicesController = handle((req) => service.paginationReceivedInvoices(req.body));
export const getReceivedInvoiceProposalController = handle((req) => service.getReceivedInvoiceProposal({ rinId: req.query.rinId }));
export const getDiscardReasonsController = handle(() => service.getDiscardReasons());
export const paginationInvoiceMailsController = handle((req) => service.paginationInvoiceMails(req.body));
export const getMailStatusController = handle(() => getMailStatus());
export const checkMailController = handle(() => checkMailNow());

export const discardReceivedInvoiceController = handle((req) =>
  service.discardReceivedInvoice({
    rinId: req.body.rinId,
    trrId: req.body.trrId,
    observation: req.body.observation || null,
    ctx: auditContext(req),
    idempotencyKey: keyOf(req),
  })
);

export const reopenReceivedInvoiceController = handle((req) =>
  service.reopenReceivedInvoice({ rinId: req.body.rinId, observation: req.body.observation || null, ctx: auditContext(req), idempotencyKey: keyOf(req) })
);
