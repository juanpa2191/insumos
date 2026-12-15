import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { invoiceMailCheckRateLimit } from "../../../common/middlewares/rateLimit.middleware.js";
import {
  discardReceivedInvoiceSchema,
  getReceivedInvoiceProposalSchema,
  paginationInvoiceMailsSchema,
  paginationReceivedInvoicesSchema,
  reopenReceivedInvoiceSchema,
} from "./receivedInvoices.validation.js";
import {
  checkMailController,
  discardReceivedInvoiceController,
  getDiscardReasonsController,
  getMailStatusController,
  getReceivedInvoiceProposalController,
  paginationInvoiceMailsController,
  paginationReceivedInvoicesController,
  reopenReceivedInvoiceController,
} from "./receivedInvoices.controller.js";

// Facturas que llegan por correo (docs/specs/SPEC_FACTURAS_CORREO.md). Verlas y registrarlas usan los permisos
// de compras; registrar es save_purchase con rinId.
const PURCHASES = PERMISSIONS.purchasing.purchases;
const P = PERMISSIONS.purchasing.receivedInvoices;
const routes = express.Router();

routes.post("/pagination_received_invoices", verifyToken, requirePermission(PURCHASES.view), paginationReceivedInvoicesSchema, validate, paginationReceivedInvoicesController);
routes.get("/get_received_invoice_proposal", verifyToken, requirePermission(PURCHASES.create), getReceivedInvoiceProposalSchema, validate, getReceivedInvoiceProposalController);
// Selector (DEC-018): solo sesión.
routes.get("/get_discard_reasons", verifyToken, getDiscardReasonsController);

// Correo: registro de lo leído, estado y revisión a pedido.
routes.post("/pagination_invoice_mails", verifyToken, requirePermission(PURCHASES.view), paginationInvoiceMailsSchema, validate, paginationInvoiceMailsController);
routes.get("/get_mail_status", verifyToken, requirePermission(PURCHASES.view), getMailStatusController);
routes.post("/check_mail", verifyToken, requirePermission(PURCHASES.create), invoiceMailCheckRateLimit, checkMailController);

// Transiciones (WORKFLOW_STANDARD, regla 3): una acción, un endpoint, un permiso.
routes.post("/discard_received_invoice", verifyToken, requirePermission(P.discard), discardReceivedInvoiceSchema, validate, discardReceivedInvoiceController);
routes.post("/reopen_received_invoice", verifyToken, requirePermission(P.reopen), reopenReceivedInvoiceSchema, validate, reopenReceivedInvoiceController);

export default routes;
