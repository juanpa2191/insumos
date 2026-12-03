// Llamadas de /api/billing/documents (docs/specs/SPEC_COBRO.md: la cuenta de cobro, etapa 1, y las notas
// crédito y débito, etapa 2). Las transiciones llevan siempre Idempotency-Key (WORKFLOW_STANDARD, regla 6).
import httpCliente from 'api/services/httpCliente';
import { idempotencyConfig } from 'utils/idempotency';

const BASE = '/billing/documents';

export const paginationDocumentsAPI = (params) => httpCliente.post(`${BASE}/pagination_documents`, params);

export const getDocumentAPI = (bdoId) => httpCliente.get(`${BASE}/get_document`, { params: { bdoId } });

/** El PDF del documento (blob, para descargarlo con su nombre). */
export const getDocumentPdfAPI = (bdoId) =>
  httpCliente.get(`${BASE}/get_document_pdf`, { params: { bdoId }, responseType: 'blob', timeout: 60000 });

export const issueChargeAccountAPI = (salId, idempotencyKey) =>
  httpCliente.post(`${BASE}/issue_charge_account`, { salId }, idempotencyConfig(idempotencyKey));

export const cancelDocumentAPI = ({ bdoId, trrId, observation }, idempotencyKey) =>
  httpCliente.post(`${BASE}/cancel_document`, { bdoId, trrId, observation }, idempotencyConfig(idempotencyKey));

export const getDocumentCancelReasonsAPI = (type) => httpCliente.get(`${BASE}/get_cancel_reasons`, { params: { type } });

// Notas crédito y débito (DESGLOSE_COBRO_ETAPA2): borrador, emisión y lo devolvible de la cuenta.
export const getNoteReasonsAPI = (type) => httpCliente.get(`${BASE}/get_note_reasons`, { params: { type } });

export const getReturnableLinesAPI = (bdoId) => httpCliente.get(`${BASE}/get_returnable_lines`, { params: { bdoId } });

/** Crea (sin bdoId, con clave) o edita un borrador de nota. */
export const saveNoteAPI = (payload, idempotencyKey) =>
  httpCliente.post(`${BASE}/save_note`, payload, payload.bdoId ? undefined : idempotencyConfig(idempotencyKey));

export const deleteNoteAPI = (bdoId) => httpCliente.post(`${BASE}/delete_note`, { bdoId });

export const issueNoteAPI = (bdoId, idempotencyKey) => httpCliente.post(`${BASE}/issue_note`, { bdoId }, idempotencyConfig(idempotencyKey));

// Envío por correo (SPEC_NOTIFICACIONES, etapa B): datos del diálogo con el historial, y el envío.
export const getDocumentEmailInfoAPI = (bdoId) => httpCliente.get(`${BASE}/get_email_info`, { params: { bdoId } });

export const sendDocumentEmailAPI = ({ bdoId, to, copyCompany }, idempotencyKey) =>
  httpCliente.post(`${BASE}/send_document_email`, { bdoId, to, copyCompany }, idempotencyConfig(idempotencyKey));
