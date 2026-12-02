import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  calculateSaleSchema,
  cancelSaleSchema,
  deleteSaleSchema,
  dispatchSaleSchema,
  exportSalesSchema,
  getAvailableLotsSchema,
  searchSaleProductsSchema,
  getCustomerAddressesSchema,
  getLotSerialsSchema,
  getSaleSchema,
  paginationSalesSchema,
  saleFilterOptionsSchema,
  saveSaleSchema,
} from "./sales.validation.js";
import {
  calculateSaleController,
  cancelSaleController,
  deleteSaleController,
  dispatchSaleController,
  exportSalesController,
  getAvailableLotsController,
  searchSaleProductsController,
  getCancelReasonsController,
  getCustomerAddressesController,
  getLotSerialsController,
  getSaleController,
  paginationSalesController,
  saleFilterOptionsController,
  saveSaleController,
} from "./sales.controller.js";

const P = PERMISSIONS.sales.sales;
const routes = express.Router();

routes.post("/pagination_sales", verifyToken, requirePermission(P.view), paginationSalesSchema, validate, paginationSalesController);
// Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado.
routes.post("/get_sales_filter_options", verifyToken, requirePermission(P.view), saleFilterOptionsSchema, validate, saleFilterOptionsController);
routes.post("/export_sales", verifyToken, requirePermission(P.export), exportSalesSchema, validate, exportSalesController);
routes.get("/get_sale", verifyToken, requirePermission(P.view), getSaleSchema, validate, getSaleController);
// Direcciones de entrega del cliente: con el permiso de ventas, sin exigir el de ver clientes.
routes.get("/get_customer_addresses", verifyToken, requirePermission(P.view), getCustomerAddressesSchema, validate, getCustomerAddressesController);
routes.get("/search_sale_products", verifyToken, requirePermission(P.view), searchSaleProductsSchema, validate, searchSaleProductsController);
routes.get("/get_available_lots", verifyToken, requirePermission(P.view), getAvailableLotsSchema, validate, getAvailableLotsController);
routes.get("/get_lot_serials", verifyToken, requirePermission(P.view), getLotSerialsSchema, validate, getLotSerialsController);
// Vista previa de importes del formulario (DEC-024: el cliente no calcula importes).
routes.post("/calculate_sale", verifyToken, requirePermission(P.create), calculateSaleSchema, validate, calculateSaleController);
// Selector (DEC-018): solo sesión.
routes.get("/get_cancel_reasons", verifyToken, getCancelReasonsController);
// Crear y editar un borrador comparten permiso: registrar ventas (SPEC_VENTAS, "Permisos").
routes.post("/save_sale", verifyToken, requirePermission(P.create), saveSaleSchema, validate, saveSaleController);
routes.put("/delete_sale", verifyToken, requirePermission(P.delete), deleteSaleSchema, validate, deleteSaleController);
// Transiciones (WORKFLOW_STANDARD, regla 3): una acción, un endpoint, un permiso.
routes.post("/dispatch_sale", verifyToken, requirePermission(P.dispatch), dispatchSaleSchema, validate, dispatchSaleController);
routes.post("/cancel_sale", verifyToken, requirePermission(P.cancel), cancelSaleSchema, validate, cancelSaleController);

export default routes;
