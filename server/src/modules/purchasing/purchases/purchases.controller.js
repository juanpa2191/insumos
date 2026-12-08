import * as service from "./purchases.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";
import { sendExport } from "../../../common/services/export.service.js";
import { canEditSalePrice } from "../../admin/products/products.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
// El autor nunca sale del body (DEC-005).

const INPUT_FIELDS = ["supId", "invoiceNumber", "invoiceDate", "notes", "lines"];
const LINE_FIELDS = ["prdId", "quantity", "unitCost", "vatRate", "lotNumber", "expiryDate", "serials", "newSalePrice", "newProfitPercent", "braId", "labId", "sanitaryRegistration"];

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
export const getSupplierProductCostController = handle((req) => service.getSupplierProductCost({ supId: req.query.supId, prdId: req.query.prdId }));
export const calculatePurchaseController = handle((req) =>
  service.calculatePurchase({ lines: (req.body.lines ?? []).map((l) => ({ quantity: l.quantity, unitCost: l.unitCost, vatRate: l.vatRate })) })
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
    input.lines = (req.body.lines ?? []).map((line) => Object.fromEntries(LINE_FIELDS.map((field) => [field, line?.[field]])));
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
