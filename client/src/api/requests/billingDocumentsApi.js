// Llamadas de /api/billing/documents (docs/specs/SPEC_COBRO.md, etapa 1: la cuenta de cobro). Las
// transiciones llevan siempre Idempotency-Key (WORKFLOW_STANDARD, regla 6).
import httpCliente from 'api/services/httpCliente';
import { idempotencyConfig } from 'utils/idempotency';

const BASE = '/billing/documents';

export const paginationDocumentsAPI = (params) => httpCliente.post(`${BASE}/pagination_documents`, params);

export const getDocumentAPI = (bdoId) => httpCliente.get(`${BASE}/get_document`, { params: { bdoId } });

/** El PDF de la cuenta de cobro (blob, para descargarlo con su nombre). */
export const getDocumentPdfAPI = (bdoId) => httpCliente.get(`${BASE}/get_document_pdf`, { params: { bdoId }, responseType: 'blob', timeout: 60000 });

export const issueChargeAccountAPI = (salId, idempotencyKey) => httpCliente.post(`${BASE}/issue_charge_account`, { salId }, idempotencyConfig(idempotencyKey));

export const cancelDocumentAPI = ({ bdoId, trrId, observation }, idempotencyKey) =>
  httpCliente.post(`${BASE}/cancel_document`, { bdoId, trrId, observation }, idempotencyConfig(idempotencyKey));

export const getDocumentCancelReasonsAPI = () => httpCliente.get(`${BASE}/get_cancel_reasons`);
