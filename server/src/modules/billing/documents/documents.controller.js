import * as service from "./documents.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
// El autor nunca sale del body (DEC-005).

const handle = (work) => async (req, res, next) => {
  try {
    return res.status(200).json(await work(req));
  } catch (err) {
    return next(err);
  }
};

const keyOf = (req) => req.get(IDEMPOTENCY_HEADER) || null;

export const paginationDocumentsController = handle((req) => service.paginationDocuments(req.body));
export const getDocumentController = handle((req) => service.getDocument(req.query.bdoId));
export const getCancelReasonsController = handle((req) => service.getCancelReasons(req.query.type || undefined));
export const getNoteReasonsController = handle((req) => service.getNoteReasons(req.query.type));
export const getReturnableLinesController = handle((req) => service.getReturnableLines(req.query.bdoId));
export const saveNoteController = handle((req) => {
  const { bdoId, parentId, type, creditKind, trrId, observation, lines } = req.body;
  return service.saveNote({
    bdoId: bdoId || null,
    input: { parentId, type, creditKind: creditKind ?? null, trrId, observation: observation || null, lines },
    ctx: auditContext(req),
    idempotencyKey: keyOf(req),
  });
});
export const deleteNoteController = handle((req) => service.deleteNote({ bdoId: req.body.bdoId, ctx: auditContext(req) }));
export const issueNoteController = handle((req) => service.issueNote({ bdoId: req.body.bdoId, ctx: auditContext(req), idempotencyKey: keyOf(req) }));
export const issueChargeAccountController = handle((req) => service.issueChargeAccount({ salId: req.body.salId, ctx: auditContext(req), idempotencyKey: keyOf(req) }));
export const getEmailInfoController = handle((req) => service.getEmailInfo(req.query.bdoId));
export const sendDocumentEmailController = handle((req) =>
  service.sendDocumentEmail({ bdoId: req.body.bdoId, to: req.body.to, copyCompany: Boolean(req.body.copyCompany), ctx: auditContext(req), idempotencyKey: keyOf(req) })
);
export const cancelDocumentController = handle((req) =>
  service.cancelDocument({ bdoId: req.body.bdoId, trrId: req.body.trrId, observation: req.body.observation || null, ctx: auditContext(req), idempotencyKey: keyOf(req) })
);

/** El PDF se muestra en el navegador (inline) y se descarga con su nombre. */
export const getDocumentPdfController = async (req, res, next) => {
  try {
    const { buffer, contentType, fileName } = await service.getDocumentPdf(req.query.bdoId);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(buffer);
  } catch (err) {
    return next(err);
  }
};
