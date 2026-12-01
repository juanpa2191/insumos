import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  changeStatusSupplierSchema,
  deleteSupplierSchema,
  exportSuppliersSchema,
  getSupplierSchema,
  getSuppliersSelectSchema,
  paginationSuppliersSchema,
  saveSupplierSchema,
  supplierFilterOptionsSchema,
} from "./suppliers.validation.js";
import {
  changeStatusSupplierController,
  deleteSupplierController,
  exportSuppliersController,
  getSupplierController,
  getSuppliersSelectController,
  paginationSuppliersController,
  saveSupplierController,
  supplierFilterOptionsController,
} from "./suppliers.controller.js";

const P = PERMISSIONS.partners.suppliers;
const routes = express.Router();

routes.post("/pagination_suppliers", verifyToken, requirePermission(P.view), paginationSuppliersSchema, validate, paginationSuppliersController);
// Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado.
routes.post("/get_suppliers_filter_options", verifyToken, requirePermission(P.view), supplierFilterOptionsSchema, validate, supplierFilterOptionsController);
// Reporte (DEC-027): permiso propio, mismo cuerpo que el listado más el formato.
routes.post("/export_suppliers", verifyToken, requirePermission(P.export), exportSuppliersSchema, validate, exportSuppliersController);
routes.get("/get_supplier", verifyToken, requirePermission(P.view), getSupplierSchema, validate, getSupplierController);
// Selector (DEC-018): solo sesión. Tipos de documento y DIVIPOLA: partners/references.
routes.get("/get_suppliers_select", verifyToken, getSuppliersSelectSchema, validate, getSuppliersSelectController);
routes.post(
  "/save_supplier",
  verifyToken,
  requirePermission((req) => (Number(req.body.supId) > 0 ? P.edit : P.create)),
  saveSupplierSchema,
  validate,
  saveSupplierController
);
routes.put("/change_status_supplier", verifyToken, requirePermission(P.changeStatus), changeStatusSupplierSchema, validate, changeStatusSupplierController);
routes.put("/delete_supplier", verifyToken, requirePermission(P.delete), deleteSupplierSchema, validate, deleteSupplierController);

export default routes;
