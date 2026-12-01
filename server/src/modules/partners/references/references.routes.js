// Catálogos de semilla de terceros. Selectores (DEC-018): solo sesión, sin permiso propio.
import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { getMunicipalitiesSchema } from "./references.validation.js";
import { getDepartmentsController, getDocumentTypesController, getMunicipalitiesController } from "./references.controller.js";

const routes = express.Router();

routes.get("/get_document_types", verifyToken, getDocumentTypesController);
routes.get("/get_departments", verifyToken, getDepartmentsController);
routes.get("/get_municipalities", verifyToken, getMunicipalitiesSchema, validate, getMunicipalitiesController);

export default routes;
