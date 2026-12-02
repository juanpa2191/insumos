import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  addProductBarcodeSchema,
  calculateSalePriceSchema,
  getPriceHistorySchema,
  paginationPriceChangesSchema,
  changeStatusProductSchema,
  deleteProductSchema,
  exportProductsSchema,
  getProductByBarcodeSchema,
  getProductSchema,
  getProductsSelectSchema,
  getProductSuppliersSchema,
  paginationProductsSchema,
  productFilterOptionsSchema,
  saveProductSchema,
} from "./products.validation.js";
import {
  addProductBarcodeController,
  calculateSalePriceController,
  getPriceHistoryController,
  paginationPriceChangesController,
  changeStatusProductController,
  deleteProductController,
  exportProductsController,
  getProductByBarcodeController,
  getProductController,
  getProductsSelectController,
  getProductSuppliersController,
  getProductTypesController,
  paginationProductsController,
  productFilterOptionsController,
  saveProductController,
} from "./products.controller.js";

const P = PERMISSIONS.admin.products;
const routes = express.Router();

routes.post("/pagination_products", verifyToken, requirePermission(P.view), paginationProductsSchema, validate, paginationProductsController);
// Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado.
routes.post("/get_products_filter_options", verifyToken, requirePermission(P.view), productFilterOptionsSchema, validate, productFilterOptionsController);
// Reporte (DEC-027): permiso propio, mismo cuerpo que el listado más el formato.
routes.post("/export_products", verifyToken, requirePermission(P.export), exportProductsSchema, validate, exportProductsController);
routes.get("/get_product", verifyToken, requirePermission(P.view), getProductSchema, validate, getProductController);
// Selectores (DEC-018): solo sesión. Los tipos son un catálogo versionado con el código.
routes.get("/get_products_select", verifyToken, getProductsSelectSchema, validate, getProductsSelectController);
routes.get("/get_product_types", verifyToken, getProductTypesController);
// Lector de códigos de barras de compras y ventas: selector, solo sesión (DEC-018, SPEC_COMPRAS).
routes.get("/get_product_by_barcode", verifyToken, getProductByBarcodeSchema, validate, getProductByBarcodeController);
// Asignar un código leído a un producto sin abrirlo: es editar el producto.
routes.post("/add_product_barcode", verifyToken, requirePermission(P.edit), addProductBarcodeSchema, validate, addProductBarcodeController);
routes.get("/get_product_suppliers", verifyToken, requirePermission(P.view), getProductSuppliersSchema, validate, getProductSuppliersController);
// Vista previa del precio de venta y el porcentaje de ganancia (SPEC_PRECIO_GANANCIA): la calcula el
// servidor (DEC-024). Permiso propio: muestra el costo.
routes.post("/calculate_sale_price", verifyToken, requirePermission(P.editPrice), calculateSalePriceSchema, validate, calculateSalePriceController);
// Historial de precios (SPEC_HISTORIAL_PRECIOS): costo de compra y precio de venta. Permiso propio: muestra el costo.
routes.get("/get_price_history", verifyToken, requirePermission(P.priceHistory), getPriceHistorySchema, validate, getPriceHistoryController);
routes.post("/pagination_price_changes", verifyToken, requirePermission(P.priceHistory), paginationPriceChangesSchema, validate, paginationPriceChangesController);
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
