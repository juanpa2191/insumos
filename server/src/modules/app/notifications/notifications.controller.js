// Autoservicio: el destinatario es siempre req.user (ENDPOINT_STANDARD, paso 1). Nada del body decide de quién son.
import * as service from "./notifications.service.js";
import { auditContext } from "../../../common/services/audit.service.js";

export const paginationNotificationsController = async (req, res, next) => {
  try {
    const { unread, first, rows } = req.body;
    return res.status(200).json(await service.paginationNotifications({ useId: req.user.useId, unread, first, rows }));
  } catch (err) {
    return next(err);
  }
};

export const getUnreadCountController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.getUnreadCount({ useId: req.user.useId }));
  } catch (err) {
    return next(err);
  }
};

export const readNotificationController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.readNotification({ ntfId: req.body.ntfId, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const readAllNotificationsController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.readAllNotifications({ ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};
