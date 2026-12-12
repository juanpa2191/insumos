import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { invoiceReadRateLimit } from "../../../common/middlewares/rateLimit.middleware.js";
import {
  calculatePurchaseSchema,
  convertInvoiceUnitsSchema,
  readInvoiceFileSchema,
  readInvoicePhotoSchema,
  cancelPurchaseSchema,
  confirmPurchaseSchema,
  deletePurchaseSchema,
  exportPurchasesSchema,
  getPurchaseSchema,
  getProductLotsSchema,
  getSupplierInvoicePrefixesSchema,
  getSupplierProductCostSchema,
  paginationPurchasesSchema,
  purchaseFilterOptionsSchema,
  savePurchaseSchema,
} from "./purchases.validation.js";
import {
  calculatePurchaseController,
  convertInvoiceUnitsController,
  readInvoiceFileController,
  readInvoicePhotoController,
  cancelPurchaseController,
  confirmPurchaseController,
  deletePurchaseController,
  exportPurchasesController,
  getCancelReasonsController,
  getPurchaseController,
  getProductLotsController,
  getSupplierInvoicePrefixesController,
  getSupplierProductCostController,
  paginationPurchasesController,
  purchaseFilterOptionsController,
  savePurchaseController,
} from "./purchases.controller.js";

const P = PERMISSIONS.purchasing.purchases;
const routes = express.Router();

routes.post("/pagination_purchases", verifyToken, requirePermission(P.view), paginationPurchasesSchema, validate, paginationPurchasesController);
// Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado.
routes.post("/get_purchases_filter_options", verifyToken, requirePermission(P.view), purchaseFilterOptionsSchema, validate, purchaseFilterOptionsController);
routes.post("/export_purchases", verifyToken, requirePermission(P.export), exportPurchasesSchema, validate, exportPurchasesController);
routes.get("/get_purchase", verifyToken, requirePermission(P.view), getPurchaseSchema, validate, getPurchaseController);
routes.get("/get_product_lots", verifyToken, requirePermission(P.view), getProductLotsSchema, validate, getProductLotsController);
// Siglas del número de factura que usó el proveedor, para proponerlas al elegirlo.
routes.get("/get_supplier_invoice_prefixes", verifyToken, requirePermission(P.view), getSupplierInvoicePrefixesSchema, validate, getSupplierInvoicePrefixesController);
routes.get("/get_supplier_product_cost", verifyToken, requirePermission(P.view), getSupplierProductCostSchema, validate, getSupplierProductCostController);
// Vista previa de importes del formulario (DEC-024: el cliente no calcula importes).
routes.post("/calculate_purchase", verifyToken, requirePermission(P.create), calculatePurchaseSchema, validate, calculatePurchaseController);
// Lector de facturas (DESGLOSE_LECTURA_FOTO): la foto en binario, hasta 5 MB (6 MB de margen para que el
// service responda con su mensaje). No escribe; cuenta por usuario.
const photoBody = express.raw({ type: ["image/jpeg", "image/png", "application/octet-stream"], limit: "6mb" });
routes.post("/read_invoice_photo", verifyToken, requirePermission(P.create), invoiceReadRateLimit, photoBody, readInvoicePhotoSchema, validate, readInvoicePhotoController);
// El XML o el .zip de la factura electrónica: mismo permiso, mismo límite y la misma respuesta que la foto
// (DESGLOSE_LECTURA_XML). El tipo lo reconoce el servicio por el contenido.
const fileBody = express.raw({ type: ["application/xml", "text/xml", "application/zip", "application/x-zip-compressed", "application/octet-stream"], limit: "6mb" });
routes.post("/read_invoice_xml", verifyToken, requirePermission(P.create), invoiceReadRateLimit, fileBody, readInvoiceFileSchema, validate, readInvoiceFileController);
routes.post("/convert_invoice_units", verifyToken, requirePermission(P.create), convertInvoiceUnitsSchema, validate, convertInvoiceUnitsController);
// Selector (DEC-018): solo sesión.
routes.get("/get_cancel_reasons", verifyToken, getCancelReasonsController);
// Crear y editar un borrador comparten permiso: registrar compras (SPEC_COMPRAS, "Permisos").
routes.post("/save_purchase", verifyToken, requirePermission(P.create), savePurchaseSchema, validate, savePurchaseController);
routes.put("/delete_purchase", verifyToken, requirePermission(P.delete), deletePurchaseSchema, validate, deletePurchaseController);
// Transiciones (WORKFLOW_STANDARD, regla 3): una acción, un endpoint, un permiso.
routes.post("/confirm_purchase", verifyToken, requirePermission(P.confirm), confirmPurchaseSchema, validate, confirmPurchaseController);
routes.post("/cancel_purchase", verifyToken, requirePermission(P.cancel), cancelPurchaseSchema, validate, cancelPurchaseController);

export default routes;
