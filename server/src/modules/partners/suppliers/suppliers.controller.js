import * as service from "./suppliers.service.js";
import { auditContext } from "../../../common/services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../../../common/services/idempotency.service.js";
import { sendExport } from "../../../common/services/export.service.js";

// El controller solo lee req, arma el contexto desde req.user y delega errores con next(err).
// El autor nunca sale del body (DEC-005).

const INPUT_FIELDS = ["idtId", "documentNumber", "personType", "businessName", "tradeName", "phone", "email", "address", "munId"];

export const paginationSuppliersController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.paginationSuppliers(req.body));
  } catch (err) {
    return next(err);
  }
};

export const supplierFilterOptionsController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getSupplierFilterOptions(req.body));
  } catch (err) {
    return next(err);
  }
};

export const exportSuppliersController = async (req, res, next) => {
  try {
    return sendExport(res, await service.exportSuppliers(req.body));
  } catch (err) {
    return next(err);
  }
};

export const getSupplierController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getSupplier(req.query.supId));
  } catch (err) {
    return next(err);
  }
};

export const getSuppliersSelectController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getSuppliersSelect({ includeId: req.query.includeId }));
  } catch (err) {
    return next(err);
  }
};

export const saveSupplierController = async (req, res, next) => {
  try {
    const supId = req.body.supId || 0;
    const input = Object.fromEntries(INPUT_FIELDS.map((field) => [field, req.body[field]]));
    const result = await service.saveSupplier({
      supId,
      input,
      ctx: auditContext(req),
      idempotencyKey: req.get(IDEMPOTENCY_HEADER) || null,
    });
    return res.status(supId ? 200 : 201).json(result);
  } catch (err) {
    return next(err);
  }
};

export const changeStatusSupplierController = async (req, res, next) => {
  try {
    const { supId, staId } = req.body;
    return res.status(200).json(await service.changeStatusSupplier({ supId, staId, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const deleteSupplierController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.deleteSupplier({ supId: req.body.supId, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};
