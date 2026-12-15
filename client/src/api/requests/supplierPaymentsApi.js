// Llamadas de /api/purchasing/supplierPayments (docs/specs/SPEC_PAGOS_PROVEEDORES.md). Registrar, anular y
// subir un soporte llevan siempre Idempotency-Key.
import httpCliente from 'api/services/httpCliente';
import { idempotencyConfig } from 'utils/idempotency';

const BASE = '/purchasing/supplierPayments';

export const paginationPayableInvoicesAPI = (params) => httpCliente.post(`${BASE}/pagination_payable_invoices`, params);

export const paginationSupplierBalancesAPI = (params) => httpCliente.post(`${BASE}/pagination_supplier_balances`, params);

/** Proveedores con compras y lo que se les debe. */
export const getPayableSuppliersAPI = () => httpCliente.get(`${BASE}/get_payable_suppliers`);

export const getInvoicePaymentsAPI = (purId) => httpCliente.get(`${BASE}/get_invoice_payments`, { params: { purId } });

export const getOpenInvoicesAPI = (supId) => httpCliente.get(`${BASE}/get_open_invoices`, { params: { supId } });

export const paginationSupplierPaymentsAPI = (params) => httpCliente.post(`${BASE}/pagination_supplier_payments`, params);

export const exportSupplierPaymentsAPI = (params) =>
  httpCliente.post(`${BASE}/export_supplier_payments`, params, { responseType: 'blob', timeout: 120000 });

export const getSupplierPaymentAPI = (spmId) => httpCliente.get(`${BASE}/get_supplier_payment`, { params: { spmId } });

/** Total de lo que se reparte (lo suma el servidor, DEC-024). */
export const calculateSupplierPaymentAPI = (invoices) => httpCliente.post(`${BASE}/calculate_supplier_payment`, { invoices });

export const saveSupplierPaymentAPI = (params, idempotencyKey) =>
  httpCliente.post(`${BASE}/save_supplier_payment`, params, idempotencyConfig(idempotencyKey));

export const getPaymentCancelReasonsAPI = () => httpCliente.get(`${BASE}/get_cancel_reasons`);

export const cancelSupplierPaymentAPI = ({ spmId, trrId, observation }, idempotencyKey) =>
  httpCliente.post(`${BASE}/cancel_supplier_payment`, { spmId, trrId, observation }, idempotencyConfig(idempotencyKey));

/** Un soporte (foto o PDF) en binario; el servidor reconoce el tipo por el contenido. */
export const uploadPaymentAttachmentAPI = ({ spmId, name, blob }, idempotencyKey) =>
  httpCliente.post(`${BASE}/upload_payment_attachment`, blob, {
    params: { spmId, name },
    headers: { ...idempotencyConfig(idempotencyKey).headers, 'Content-Type': 'application/octet-stream' },
    timeout: 120000
  });

export const getPaymentAttachmentAPI = (spfId) =>
  httpCliente.get(`${BASE}/get_payment_attachment`, { params: { spfId }, responseType: 'blob', timeout: 60000 });

export const deletePaymentAttachmentAPI = (spfId) => httpCliente.put(`${BASE}/delete_payment_attachment`, { spfId });
