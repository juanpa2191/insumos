import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  changeStatusCustomerSchema,
  deleteCustomerSchema,
  exportCustomersSchema,
  getCustomerSchema,
  getCustomersSelectSchema,
  getMunicipalitiesSchema,
  paginationCustomersSchema,
  saveCustomerSchema,
} from "./customers.validation.js";
import {
  changeStatusCustomerController,
  deleteCustomerController,
  exportCustomersController,
  getCustomerController,
  getCustomersSelectController,
  getDepartmentsController,
  getDocumentTypesController,
  getMunicipalitiesController,
  paginationCustomersController,
  saveCustomerController,
} from "./customers.controller.js";

const P = PERMISSIONS.partners.customers;
const routes = express.Router();

routes.post("/pagination_customers", verifyToken, requirePermission(P.view), paginationCustomersSchema, validate, paginationCustomersController);
// Reporte (DEC-027): permiso propio, mismo cuerpo que el listado más el formato.
routes.post("/export_customers", verifyToken, requirePermission(P.export), exportCustomersSchema, validate, exportCustomersController);
routes.get("/get_customer", verifyToken, requirePermission(P.view), getCustomerSchema, validate, getCustomerController);
// Selectores (DEC-018): solo sesión. Tipos de documento y DIVIPOLA son catálogos de semilla.
routes.get("/get_customers_select", verifyToken, getCustomersSelectSchema, validate, getCustomersSelectController);
routes.get("/get_document_types", verifyToken, getDocumentTypesController);
routes.get("/get_departments", verifyToken, getDepartmentsController);
routes.get("/get_municipalities", verifyToken, getMunicipalitiesSchema, validate, getMunicipalitiesController);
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
