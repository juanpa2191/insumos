import * as service from "./purchases.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";
import { sendExport } from "../../../common/services/export.service.js";
import { canEditSalePrice } from "../../admin/products/products.service.js";
import { convertInvoiceUnits, readInvoice, readInvoiceFile } from "./invoiceReader/invoiceReading.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
// El autor nunca sale del body (DEC-005).

const INPUT_FIELDS = ["supId", "invoiceNumber", "invoiceDate", "discountPercent", "notes", "lines"];
const LINE_FIELDS = ["prdId", "quantity", "unitCost", "discountPercent", "vatRate", "lotNumber", "expiryDate", "serials", "newSalePrice", "newProfitPercent", "braId", "labId", "sanitaryRegistration", "source"];
const SOURCE_FIELDS = ["key", "description", "invoiceUnits", "productUnits"];

/** Origen de la línea leída de la factura: solo sus cuatro campos (DESGLOSE_LECTURA_FOTO, tarea 5). */
const pickSource = (source) => (source && typeof source === "object" ? Object.fromEntries(SOURCE_FIELDS.map((field) => [field, source[field]])) : undefined);

const handle = (work, status = 200) => async (req, res, next) => {
  try {
    return res.status(typeof status === "function" ? status(req) : status).json(await work(req));
  } catch (err) {
    return next(err);
  }
};

const keyOf = (req) => req.get(IDEMPOTENCY_HEADER) || null;

export const paginationPurchasesController = handle((req) => service.paginationPurchases(req.body));
export const purchaseFilterOptionsController = handle((req) => service.getPurchaseFilterOptions(req.body));
export const getPurchaseController = handle((req) => service.getPurchase(req.query.purId));
export const getProductLotsController = handle((req) => service.getProductLots({ prdId: req.query.prdId }));
export const getSupplierInvoicePrefixesController = handle((req) => service.getSupplierInvoicePrefixes({ supId: req.query.supId }));
export const getSupplierProductCostController = handle((req) => service.getSupplierProductCost({ supId: req.query.supId, prdId: req.query.prdId }));
export const calculatePurchaseController = handle((req) =>
  service.calculatePurchase({
    lines: (req.body.lines ?? []).map((l) => ({ quantity: l.quantity, unitCost: l.unitCost, discountPercent: l.discountPercent, vatRate: l.vatRate })),
    discountPercent: req.body.discountPercent,
  })
);
// Lector de facturas (DESGLOSE_LECTURA_FOTO): la foto llega en binario (express.raw en la ruta). No escribe.
export const readInvoiceFileController = handle((req) => readInvoiceFile({ buffer: req.body, supId: req.query.supId || null }));
export const readInvoicePhotoController = handle((req) => readInvoice({ buffer: req.body, supId: req.query.supId || null, useId: req.user.useId }));
export const convertInvoiceUnitsController = handle((req) =>
  convertInvoiceUnits({ quantity: req.body.quantity, unitCost: req.body.unitCost ?? null, invoiceUnits: req.body.invoiceUnits, productUnits: req.body.productUnits })
);
export const getCancelReasonsController = handle(() => service.getCancelReasons());

export const exportPurchasesController = async (req, res, next) => {
  try {
    return sendExport(res, await service.exportPurchases(req.body));
  } catch (err) {
    return next(err);
  }
};

export const savePurchaseController = handle(
  async (req) => {
    const input = Object.fromEntries(INPUT_FIELDS.map((field) => [field, req.body[field]]));
    input.lines = (req.body.lines ?? []).map((line) => ({ ...Object.fromEntries(LINE_FIELDS.map((field) => [field, line?.[field]])), source: pickSource(line?.source) }));
    // Solo al crear: la factura recibida por correo de la que sale la compra (SPEC_FACTURAS_CORREO).
    if (!req.body.purId && req.body.rinId) input.rinId = req.body.rinId;
    const canEditPrice = await canEditSalePrice(req.user);
    return service.savePurchase({ purId: req.body.purId || 0, input, canEditPrice, ctx: auditContext(req), idempotencyKey: keyOf(req) });
  },
  (req) => (req.body.purId ? 200 : 201)
);

export const deletePurchaseController = handle((req) => service.deletePurchase({ purId: req.body.purId, ctx: auditContext(req) }));

export const confirmPurchaseController = handle((req) => service.confirmPurchase({ purId: req.body.purId, ctx: auditContext(req), idempotencyKey: keyOf(req) }));

export const cancelPurchaseController = handle((req) =>
  service.cancelPurchase({ purId: req.body.purId, trrId: req.body.trrId, observation: req.body.observation || null, ctx: auditContext(req), idempotencyKey: keyOf(req) })
);
