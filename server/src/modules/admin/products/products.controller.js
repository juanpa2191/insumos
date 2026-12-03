import * as service from "./products.service.js";
import { calculateSalePrice } from "./productPricing.js";
import { getPriceHistory, paginationPriceChanges } from "./productPriceHistory.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";
import { sendExport } from "../../../common/services/export.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
// El autor nunca sale del body (DEC-005).

const INPUT_FIELDS = [
  "code",
  "name",
  "description",
  "ptyId",
  "catId",
  "braId",
  "labId",
  "reference",
  "sanitaryRegistration",
  "usage",
  "saleUnitPrsId",
  "contentQuantity",
  "contentPrsId",
  "salePrice",
  "profitPercent",
  "hasVat",
  "vatRate",
  "tracksLot",
  "tracksExpiry",
  "isSterile",
  "coldChain",
  "minStock",
  "phfId",
  "ingredients",
  "routeIds",
  "barcodes",
];

export const paginationProductsController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.paginationProducts(req.body));
  } catch (err) {
    return next(err);
  }
};

export const productFilterOptionsController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getProductFilterOptions(req.body));
  } catch (err) {
    return next(err);
  }
};

export const exportProductsController = async (req, res, next) => {
  try {
    return sendExport(res, await service.exportProducts(req.body));
  } catch (err) {
    return next(err);
  }
};

export const getProductController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getProduct(req.query.prdId));
  } catch (err) {
    return next(err);
  }
};

export const getProductsSelectController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getProductsSelect({ includeId: req.query.includeId, search: req.query.search }));
  } catch (err) {
    return next(err);
  }
};

export const getProductTypesController = (_req, res, next) => {
  try {
    return res.status(200).json(service.getProductTypes());
  } catch (err) {
    return next(err);
  }
};

export const saveProductController = async (req, res, next) => {
  try {
    const prdId = req.body.prdId || 0;
    const input = Object.fromEntries(INPUT_FIELDS.map((field) => [field, req.body[field]]));
    const result = await service.saveProduct({
      prdId,
      input,
      ctx: auditContext(req),
      idempotencyKey: req.get(IDEMPOTENCY_HEADER) || null,
    });
    return res.status(prdId ? 200 : 201).json(result);
  } catch (err) {
    return next(err);
  }
};

export const changeStatusProductController = async (req, res, next) => {
  try {
    const { prdId, staId } = req.body;
    return res.status(200).json(await service.changeStatusProduct({ prdId, staId, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const deleteProductController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.deleteProduct({ prdId: req.body.prdId, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const getProductByBarcodeController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getProductByBarcode({ code: req.query.code }));
  } catch (err) {
    return next(err);
  }
};

export const addProductBarcodeController = async (req, res, next) => {
  try {
    const { prdId, code } = req.body;
    return res.status(200).json(await service.addProductBarcode({ prdId, code, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const getProductSuppliersController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getProductSuppliers(req.query.prdId));
  } catch (err) {
    return next(err);
  }
};

export const calculateSalePriceController = (req, res, next) => {
  try {
    const { cost, percent, price } = req.body;
    return res.status(200).json(calculateSalePrice({ cost, percent, price }));
  } catch (err) {
    return next(err);
  }
};

export const getPriceHistoryController = async (req, res, next) => {
  try {
    return res.status(200).json(await getPriceHistory(req.query.prdId));
  } catch (err) {
    return next(err);
  }
};

export const paginationPriceChangesController = async (req, res, next) => {
  try {
    const { first, rows, page, limit, search, trend } = req.body;
    return res.status(200).json(await paginationPriceChanges({ first, rows, page, limit, search, trend }));
  } catch (err) {
    return next(err);
  }
};
