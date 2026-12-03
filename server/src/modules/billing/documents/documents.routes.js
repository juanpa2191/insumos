import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  cancelDocumentSchema,
  getCancelReasonsSchema,
  getDocumentSchema,
  getNoteReasonsSchema,
  issueChargeAccountSchema,
  issueNoteSchema,
  noteIdSchema,
  paginationDocumentsSchema,
  saveNoteSchema,
  sendDocumentEmailSchema,
} from "./documents.validation.js";
import {
  cancelDocumentController,
  deleteNoteController,
  getCancelReasonsController,
  getDocumentController,
  getDocumentPdfController,
  getEmailInfoController,
  getNoteReasonsController,
  getReturnableLinesController,
  issueChargeAccountController,
  issueNoteController,
  paginationDocumentsController,
  saveNoteController,
  sendDocumentEmailController,
} from "./documents.controller.js";

const P = PERMISSIONS.billing.documents;
const routes = express.Router();

routes.post("/pagination_documents", verifyToken, requirePermission(P.view), paginationDocumentsSchema, validate, paginationDocumentsController);
routes.get("/get_document", verifyToken, requirePermission(P.view), getDocumentSchema, validate, getDocumentController);
// PDF del documento (DESGLOSE_COBRO_ETAPA1 y ETAPA2, N13): reporte de un registro con el diseño de la muestra.
routes.get("/get_document_pdf", verifyToken, requirePermission(P.view), getDocumentSchema, validate, getDocumentPdfController);
// Selector (DEC-018): solo sesión.
routes.get("/get_cancel_reasons", verifyToken, getCancelReasonsSchema, validate, getCancelReasonsController);
routes.get("/get_note_reasons", verifyToken, getNoteReasonsSchema, validate, getNoteReasonsController);
// Notas crédito y débito (DESGLOSE_COBRO_ETAPA2): el borrador se prepara con saveNote y se emite con issue.
routes.get("/get_returnable_lines", verifyToken, requirePermission(P.saveNote), getDocumentSchema, validate, getReturnableLinesController);
routes.post("/save_note", verifyToken, requirePermission(P.saveNote), saveNoteSchema, validate, saveNoteController);
routes.post("/delete_note", verifyToken, requirePermission(P.saveNote), noteIdSchema, validate, deleteNoteController);
// Transiciones (WORKFLOW_STANDARD, regla 3): una acción, un endpoint, un permiso.
routes.post("/issue_charge_account", verifyToken, requirePermission(P.issue), issueChargeAccountSchema, validate, issueChargeAccountController);
routes.post("/issue_note", verifyToken, requirePermission(P.issue), issueNoteSchema, validate, issueNoteController);
// Envío por correo (SPEC_NOTIFICACIONES, etapa B): no es transición; encola en la bandeja de salida (DEC-041).
routes.get("/get_email_info", verifyToken, requirePermission(P.sendEmail), getDocumentSchema, validate, getEmailInfoController);
routes.post("/send_document_email", verifyToken, requirePermission(P.sendEmail), sendDocumentEmailSchema, validate, sendDocumentEmailController);
routes.post("/cancel_document", verifyToken, requirePermission(P.cancel), cancelDocumentSchema, validate, cancelDocumentController);

export default routes;
