import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  changeStatusProductSchema,
  deleteProductSchema,
  exportProductsSchema,
  getProductSchema,
  getProductsSelectSchema,
  paginationProductsSchema,
  saveProductSchema,
} from "./products.validation.js";
import {
  changeStatusProductController,
  deleteProductController,
  exportProductsController,
  getProductController,
  getProductsSelectController,
  getProductTypesController,
  paginationProductsController,
  saveProductController,
} from "./products.controller.js";

const P = PERMISSIONS.admin.products;
const routes = express.Router();

routes.post("/pagination_products", verifyToken, requirePermission(P.view), paginationProductsSchema, validate, paginationProductsController);
// Reporte (DEC-027): permiso propio, mismo cuerpo que el listado más el formato.
routes.post("/export_products", verifyToken, requirePermission(P.export), exportProductsSchema, validate, exportProductsController);
routes.get("/get_product", verifyToken, requirePermission(P.view), getProductSchema, validate, getProductController);
// Selectores (DEC-018): solo sesión. Los tipos son un catálogo versionado con el código.
routes.get("/get_products_select", verifyToken, getProductsSelectSchema, validate, getProductsSelectController);
routes.get("/get_product_types", verifyToken, getProductTypesController);
routes.post(
  "/save_product",
  verifyToken,
  requirePermission((req) => (Number(req.body.prdId) > 0 ? P.edit : P.create)),
  saveProductSchema,
  validate,
  saveProductController
);
routes.put("/change_status_product", verifyToken, requirePermission(P.changeStatus), changeStatusProductSchema, validate, changeStatusProductController);
routes.put("/delete_product", verifyToken, requirePermission(P.delete), deleteProductSchema, validate, deleteProductController);

export default routes;
