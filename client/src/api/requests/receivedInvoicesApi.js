// Llamadas de /api/purchasing/receivedInvoices: facturas que llegan por correo
// (docs/specs/SPEC_FACTURAS_CORREO.md). Registrar una factura es guardar su compra (purchasesApi, con rinId).
import httpCliente from 'api/services/httpCliente';
import { idempotencyConfig } from 'utils/idempotency';

const BASE = '/purchasing/receivedInvoices';

export const paginationReceivedInvoicesAPI = (params) => httpCliente.post(`${BASE}/pagination_received_invoices`, params);

/** La propuesta de compra de la factura: lo mismo que responde "Cargar factura (XML)". */
export const getReceivedInvoiceProposalAPI = (rinId) =>
  httpCliente.get(`${BASE}/get_received_invoice_proposal`, { params: { rinId }, timeout: 60000 });

export const getDiscardReasonsAPI = () => httpCliente.get(`${BASE}/get_discard_reasons`);

export const discardReceivedInvoiceAPI = ({ rinId, trrId, observation }, idempotencyKey) =>
  httpCliente.post(`${BASE}/discard_received_invoice`, { rinId, trrId, observation }, idempotencyConfig(idempotencyKey));

export const reopenReceivedInvoiceAPI = (rinId, idempotencyKey) =>
  httpCliente.post(`${BASE}/reopen_received_invoice`, { rinId }, idempotencyConfig(idempotencyKey));

export const paginationInvoiceMailsAPI = (params) => httpCliente.post(`${BASE}/pagination_invoice_mails`, params);

export const getMailStatusAPI = () => httpCliente.get(`${BASE}/get_mail_status`);

/** Revisa el buzón ahora: hasta 50 correos, puede tardar. */
export const checkMailAPI = () => httpCliente.post(`${BASE}/check_mail`, {}, { timeout: 180000 });
