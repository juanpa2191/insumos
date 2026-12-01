import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { saveSettingSchema } from "./settings.validation.js";
import { getSettingsController, saveSettingController } from "./settings.controller.js";

const P = PERMISSIONS.app.settings;
const routes = express.Router();

routes.get("/get_settings", verifyToken, requirePermission(P.view), getSettingsController);
routes.put("/save_setting", verifyToken, requirePermission(P.edit), saveSettingSchema, validate, saveSettingController);

export default routes;
