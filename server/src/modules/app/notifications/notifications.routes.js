// Notificaciones de la campana (SPEC_NOTIFICACIONES, etapa D). De autoservicio: solo verifyToken, sin
// requirePermission; cada usuario ve y marca solo las suyas (el service filtra por req.user.useId).
import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { paginationNotificationsSchema, readNotificationSchema } from "./notifications.validation.js";
import {
  getUnreadCountController,
  paginationNotificationsController,
  readAllNotificationsController,
  readNotificationController,
} from "./notifications.controller.js";

const routes = express.Router();

routes.post("/pagination_notifications", verifyToken, paginationNotificationsSchema, validate, paginationNotificationsController);
routes.get("/get_unread_count", verifyToken, getUnreadCountController);
routes.put("/read_notification", verifyToken, readNotificationSchema, validate, readNotificationController);
routes.put("/read_all_notifications", verifyToken, readAllNotificationsController);

export default routes;
