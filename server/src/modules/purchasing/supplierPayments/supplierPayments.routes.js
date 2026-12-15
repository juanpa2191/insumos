import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { attachmentUploadRateLimit } from "../../../common/middlewares/rateLimit.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import * as schema from "./supplierPayments.validation.js";
import * as controller from "./supplierPayments.controller.js";

// Pagos a proveedores con sus soportes (docs/specs/SPEC_PAGOS_PROVEEDORES.md).
const P = PERMISSIONS.purchasing.supplierPayments;
const routes = express.Router();

// Facturas con su saldo y lo que se debe por proveedor.
routes.post("/pagination_payable_invoices", verifyToken, requirePermission(P.view), schema.paginationPayableInvoicesSchema, validate, controller.paginationPayableInvoicesController);
routes.post("/pagination_supplier_balances", verifyToken, requirePermission(P.view), schema.paginationSupplierBalancesSchema, validate, controller.paginationSupplierBalancesController);
routes.get("/get_payable_suppliers", verifyToken, requirePermission(P.view), controller.getPayableSuppliersController);
routes.get("/get_invoice_payments", verifyToken, requirePermission(P.view), schema.getInvoicePaymentsSchema, validate, controller.getInvoicePaymentsController);

// Pagos.
routes.post("/pagination_supplier_payments", verifyToken, requirePermission(P.view), schema.paginationSupplierPaymentsSchema, validate, controller.paginationSupplierPaymentsController);
routes.post("/export_supplier_payments", verifyToken, requirePermission(P.export), schema.exportSupplierPaymentsSchema, validate, controller.exportSupplierPaymentsController);
routes.get("/get_supplier_payment", verifyToken, requirePermission(P.view), schema.getSupplierPaymentSchema, validate, controller.getSupplierPaymentController);
routes.get("/get_open_invoices", verifyToken, requirePermission(P.create), schema.getOpenInvoicesSchema, validate, controller.getOpenInvoicesController);
// Vista previa del total del reparto (DEC-024: el cliente no suma importes).
routes.post("/calculate_supplier_payment", verifyToken, requirePermission(P.create), schema.calculateSupplierPaymentSchema, validate, controller.calculateSupplierPaymentController);
routes.post("/save_supplier_payment", verifyToken, requirePermission(P.create), schema.saveSupplierPaymentSchema, validate, controller.saveSupplierPaymentController);
// Selector (DEC-018): solo sesión.
routes.get("/get_cancel_reasons", verifyToken, controller.getCancelReasonsController);
routes.post("/cancel_supplier_payment", verifyToken, requirePermission(P.cancel), schema.cancelSupplierPaymentSchema, validate, controller.cancelSupplierPaymentController);

// Soportes: el archivo en binario, hasta 5 MB (6 MB de margen para que el service responda con su mensaje).
const fileBody = express.raw({ type: ["image/jpeg", "image/png", "application/pdf", "application/octet-stream"], limit: "6mb" });
routes.post("/upload_payment_attachment", verifyToken, requirePermission(P.create), attachmentUploadRateLimit, fileBody, schema.uploadPaymentAttachmentSchema, validate, controller.uploadPaymentAttachmentController);
routes.get("/get_payment_attachment", verifyToken, requirePermission(P.view), schema.getPaymentAttachmentSchema, validate, controller.getPaymentAttachmentController);
routes.put("/delete_payment_attachment", verifyToken, requirePermission(P.create), schema.deletePaymentAttachmentSchema, validate, controller.deletePaymentAttachmentController);

export default routes;
