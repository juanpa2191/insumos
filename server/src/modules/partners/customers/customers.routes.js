import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  changeStatusCustomerSchema,
  customerFilterOptionsSchema,
  deleteCustomerSchema,
  exportCustomersSchema,
  getCustomerSchema,
  getCustomersSelectSchema,
  paginationCustomersSchema,
  saveCustomerSchema,
} from "./customers.validation.js";
import {
  changeStatusCustomerController,
  customerFilterOptionsController,
  deleteCustomerController,
  exportCustomersController,
  getCustomerController,
  getCustomersSelectController,
  paginationCustomersController,
  saveCustomerController,
} from "./customers.controller.js";

const P = PERMISSIONS.partners.customers;
const routes = express.Router();

routes.post("/pagination_customers", verifyToken, requirePermission(P.view), paginationCustomersSchema, validate, paginationCustomersController);
// Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado.
routes.post("/get_customers_filter_options", verifyToken, requirePermission(P.view), customerFilterOptionsSchema, validate, customerFilterOptionsController);
// Reporte (DEC-027): permiso propio, mismo cuerpo que el listado más el formato.
routes.post("/export_customers", verifyToken, requirePermission(P.export), exportCustomersSchema, validate, exportCustomersController);
routes.get("/get_customer", verifyToken, requirePermission(P.view), getCustomerSchema, validate, getCustomerController);
// Selector (DEC-018): solo sesión. Tipos de documento y DIVIPOLA: partners/references.
routes.get("/get_customers_select", verifyToken, getCustomersSelectSchema, validate, getCustomersSelectController);
routes.post(
  "/save_customer",
  verifyToken,
  requirePermission((req) => (Number(req.body.cusId) > 0 ? P.edit : P.create)),
  saveCustomerSchema,
  validate,
  saveCustomerController
);
routes.put("/change_status_customer", verifyToken, requirePermission(P.changeStatus), changeStatusCustomerSchema, validate, changeStatusCustomerController);
routes.put("/delete_customer", verifyToken, requirePermission(P.delete), deleteCustomerSchema, validate, deleteCustomerController);

export default routes;
