import express from "express";
import { body, query } from "express-validator";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { companyImageKeySchema, saveCompanyImageSchema, saveSettingSchema } from "./settings.validation.js";
import {
  deleteCompanyImageController,
  getCompanyImageController,
  getSettingsController,
  listCompanyImagesController,
  saveCompanyImageController,
  saveSettingController,
} from "./settings.controller.js";


const P = PERMISSIONS.app.settings;
const routes = express.Router();

routes.get("/get_settings", verifyToken, requirePermission(P.view), getSettingsController);
routes.put("/save_setting", verifyToken, requirePermission(P.edit), saveSettingSchema, validate, saveSettingController);

// Imágenes de la empresa para los documentos (DESGLOSE_COBRO_ETAPA1, P3).
routes.get("/get_company_images", verifyToken, requirePermission(P.view), listCompanyImagesController);
routes.get("/get_company_image", verifyToken, requirePermission(P.view), companyImageKeySchema(query), validate, getCompanyImageController);
routes.post("/save_company_image", verifyToken, requirePermission(P.edit), saveCompanyImageSchema, validate, saveCompanyImageController);
routes.post("/delete_company_image", verifyToken, requirePermission(P.edit), companyImageKeySchema(body), validate, deleteCompanyImageController);

export default routes;
