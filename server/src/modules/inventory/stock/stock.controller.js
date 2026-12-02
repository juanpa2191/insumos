import * as service from "./stock.service.js";
import { sendExport } from "../../../common/services/export.service.js";

// El controller solo lee req y delega errores con next(err).

const handle = (work) => async (req, res, next) => {
  try {
    return res.status(200).json(await work(req));
  } catch (err) {
    return next(err);
  }
};

export const paginationStockController = handle((req) => service.paginationStock(req.body));
export const stockFilterOptionsController = handle((req) => service.getStockFilterOptions(req.body));
export const getLotMovementsController = handle((req) => service.getLotMovements(req.query.lotId));

export const exportStockController = async (req, res, next) => {
  try {
    return sendExport(res, await service.exportStock(req.body));
  } catch (err) {
    return next(err);
  }
};
