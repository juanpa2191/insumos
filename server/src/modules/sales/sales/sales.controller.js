import * as service from "./sales.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";
import { sendExport } from "../../../common/services/export.service.js";
import { canEditSalePrice } from "../../admin/products/products.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
// El autor nunca sale del body (DEC-005).

const INPUT_FIELDS = ["cusId", "cadId", "saleDate", "notes", "lines"];
const LINE_FIELDS = ["prdId", "lotId", "quantity", "unitPrice", "serIds", "updateProductPrice", "profitPercent"];

const handle = (work, status = 200) => async (req, res, next) => {
  try {
    return res.status(typeof status === "function" ? status(req) : status).json(await work(req));
  } catch (err) {
    return next(err);
  }
};

const keyOf = (req) => req.get(IDEMPOTENCY_HEADER) || null;

export const paginationSalesController = handle((req) => service.paginationSales(req.body));
export const saleFilterOptionsController = handle((req) => service.getSaleFilterOptions(req.body));
export const getSaleController = handle((req) => service.getSale(req.query.salId));
export const getCustomerAddressesController = handle((req) => service.getCustomerAddresses({ cusId: req.query.cusId }));
// El costo de cada lote solo va a quien puede cambiar el precio de venta (SPEC_PRECIO_GANANCIA).
export const getAvailableLotsController = handle(async (req) =>
  service.getAvailableLots({ prdId: req.query.prdId, date: req.query.date || null, withCost: await canEditSalePrice(req.user) })
);
export const searchSaleProductsController = handle((req) => service.searchSaleProducts({ search: req.query.search, date: req.query.date || null }));
export const getLotSerialsController = handle((req) => service.getLotSerials({ lotId: req.query.lotId }));
export const calculateSaleController = handle((req) =>
  service.calculateSale({ lines: (req.body.lines ?? []).map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice })) })
);
export const getCancelReasonsController = handle(() => service.getCancelReasons());

export const exportSalesController = async (req, res, next) => {
  try {
    return sendExport(res, await service.exportSales(req.body));
  } catch (err) {
    return next(err);
  }
};

export const saveSaleController = handle(
  async (req) => {
    const input = Object.fromEntries(INPUT_FIELDS.map((field) => [field, req.body[field]]));
    input.lines = (req.body.lines ?? []).map((line) => {
      const clean = Object.fromEntries(LINE_FIELDS.map((field) => [field, line?.[field]]));
      return { ...clean, lotId: clean.lotId || null, serIds: clean.serIds ?? [] };
    });
    const canEditPrice = await canEditSalePrice(req.user);
    return service.saveSale({ salId: req.body.salId || 0, input, canEditPrice, ctx: auditContext(req), idempotencyKey: keyOf(req) });
  },
  (req) => (req.body.salId ? 200 : 201)
);

export const deleteSaleController = handle((req) => service.deleteSale({ salId: req.body.salId, ctx: auditContext(req) }));

export const dispatchSaleController = handle((req) => service.dispatchSale({ salId: req.body.salId, ctx: auditContext(req), idempotencyKey: keyOf(req) }));

export const cancelSaleController = handle((req) =>
  service.cancelSale({ salId: req.body.salId, trrId: req.body.trrId, observation: req.body.observation || null, ctx: auditContext(req), idempotencyKey: keyOf(req) })
);
