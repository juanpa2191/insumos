// Notificaciones de la campana (SPEC_NOTIFICACIONES, etapa D). De autoservicio: solo verifyToken, sin
// requirePermission; cada usuario ve y marca solo las suyas (el service filtra por req.user.useId).
import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import {
  deletePushSubscriptionSchema,
  paginationNotificationsSchema,
  readNotificationSchema,
  savePushSubscriptionSchema,
} from "./notifications.validation.js";
import {
  deletePushSubscriptionController,
  getPushConfigController,
  getUnreadCountController,
  paginationNotificationsController,
  readAllNotificationsController,
  readNotificationController,
  savePushSubscriptionController,
} from "./notifications.controller.js";

const routes = express.Router();

routes.post("/pagination_notifications", verifyToken, paginationNotificationsSchema, validate, paginationNotificationsController);
routes.get("/get_unread_count", verifyToken, getUnreadCountController);
routes.put("/read_notification", verifyToken, readNotificationSchema, validate, readNotificationController);
routes.put("/read_all_notifications", verifyToken, readAllNotificationsController);

// Notificaciones push (DESGLOSE_NOTIFICACIONES_ETAPA_F): cada usuario suscribe sus propios navegadores.
routes.get("/get_push_config", verifyToken, getPushConfigController);
routes.post("/save_push_subscription", verifyToken, savePushSubscriptionSchema, validate, savePushSubscriptionController);
routes.put("/delete_push_subscription", verifyToken, deletePushSubscriptionSchema, validate, deletePushSubscriptionController);

export default routes;
