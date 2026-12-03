import { body } from "express-validator";
import { paginationRules } from "../../../common/utils/validation.utils.js";
import { isAllowedPushEndpoint } from "../../../common/services/push.service.js";

export const paginationNotificationsSchema = [
  ...paginationRules(),
  body("unread").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("unread debe ser verdadero o falso.").toBoolean(),
];

export const readNotificationSchema = [body("ntfId").isInt({ min: 1 }).withMessage("Notificación inválida.").toInt()];

// Suscripción push (DESGLOSE_NOTIFICACIONES_ETAPA_F, F4): el endpoint solo de un servicio de push conocido (SSRF).
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;
const endpointRule = () =>
  body("endpoint")
    .isString()
    .withMessage("Suscripción inválida.")
    .bail()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Suscripción inválida.")
    .bail()
    .custom(isAllowedPushEndpoint)
    .withMessage("El servicio de notificaciones de este navegador no está admitido.");

/** Clave del navegador en base64url, con el largo que da la especificación (p256dh: 65 bytes; auth: 16). */
const keyRule = (field, min, max) =>
  body(field)
    .custom((value) => typeof value === "string" && value.length >= min && value.length <= max && BASE64URL.test(value))
    .withMessage("Suscripción inválida.");

export const savePushSubscriptionSchema = [endpointRule(), keyRule("keys.p256dh", 80, 100), keyRule("keys.auth", 16, 40)];

export const deletePushSubscriptionSchema = [endpointRule()];
