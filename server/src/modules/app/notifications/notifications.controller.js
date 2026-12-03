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

// Notificaciones push (DESGLOSE_NOTIFICACIONES_ETAPA_F, F8).
export const getPushConfigController = async (req, res, next) => {
  try {
    return res.status(200).json(service.getPushConfig());
  } catch (err) {
    return next(err);
  }
};

export const savePushSubscriptionController = async (req, res, next) => {
  try {
    const { endpoint, keys } = req.body;
    return res
      .status(200)
      .json(await service.savePushSubscription({ endpoint, keys, userAgent: req.get("user-agent"), sid: req.user.sid, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};

export const deletePushSubscriptionController = async (req, res, next) => {
  try {
    return res.status(200).json(await service.deletePushSubscription({ endpoint: req.body.endpoint, ctx: auditContext(req) }));
  } catch (err) {
    return next(err);
  }
};
