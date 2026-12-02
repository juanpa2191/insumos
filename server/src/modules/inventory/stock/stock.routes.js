import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { exportStockSchema, getLotMovementsSchema, paginationStockSchema, stockFilterOptionsSchema } from "./stock.validation.js";
import { exportStockController, getLotMovementsController, paginationStockController, stockFilterOptionsController } from "./stock.controller.js";

const P = PERMISSIONS.inventory.stock;
const routes = express.Router();

routes.post("/pagination_stock", verifyToken, requirePermission(P.view), paginationStockSchema, validate, paginationStockController);
// Opciones de los desplegables (DEC-040): mismo cuerpo que el listado.
routes.post("/get_stock_filter_options", verifyToken, requirePermission(P.view), stockFilterOptionsSchema, validate, stockFilterOptionsController);
routes.post("/export_stock", verifyToken, requirePermission(P.export), exportStockSchema, validate, exportStockController);
routes.get("/get_lot_movements", verifyToken, requirePermission(P.view), getLotMovementsSchema, validate, getLotMovementsController);

export default routes;
