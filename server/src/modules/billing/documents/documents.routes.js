import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { cancelDocumentSchema, getDocumentSchema, issueChargeAccountSchema, paginationDocumentsSchema } from "./documents.validation.js";
import {
  cancelDocumentController,
  getCancelReasonsController,
  getDocumentController,
  getDocumentPdfController,
  issueChargeAccountController,
  paginationDocumentsController,
} from "./documents.controller.js";

const P = PERMISSIONS.billing.documents;
const routes = express.Router();

routes.post("/pagination_documents", verifyToken, requirePermission(P.view), paginationDocumentsSchema, validate, paginationDocumentsController);
routes.get("/get_document", verifyToken, requirePermission(P.view), getDocumentSchema, validate, getDocumentController);
// PDF de la cuenta de cobro (DESGLOSE_COBRO_ETAPA1): reporte de un registro con el diseño de la muestra.
routes.get("/get_document_pdf", verifyToken, requirePermission(P.view), getDocumentSchema, validate, getDocumentPdfController);
// Selector (DEC-018): solo sesión.
routes.get("/get_cancel_reasons", verifyToken, getCancelReasonsController);
// Transiciones (WORKFLOW_STANDARD, regla 3): una acción, un endpoint, un permiso.
routes.post("/issue_charge_account", verifyToken, requirePermission(P.issue), issueChargeAccountSchema, validate, issueChargeAccountController);
routes.post("/cancel_document", verifyToken, requirePermission(P.cancel), cancelDocumentSchema, validate, cancelDocumentController);

export default routes;
