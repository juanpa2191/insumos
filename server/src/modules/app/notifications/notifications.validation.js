import { body } from "express-validator";
import { paginationRules } from "../../../common/utils/validation.utils.js";

export const paginationNotificationsSchema = [
  ...paginationRules(),
  body("unread").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("unread debe ser verdadero o falso.").toBoolean(),
];

export const readNotificationSchema = [body("ntfId").isInt({ min: 1 }).withMessage("Notificación inválida.").toInt()];
