// Notificaciones de la campana (SPEC_NOTIFICACIONES, etapa D; DESGLOSE_NOTIFICACIONES_ETAPA_D, P7).
//
// 1. El caso de uso crea las notificaciones con createNotifications(tx, …) DENTRO de su transacción.
// 2. Después del commit llama a publishNotifications(filas): se emiten a user:<useId> por Socket.IO.
//
// tbl_notifications es un registro transitorio (DATABASE_STANDARD, "Tablas exentas"): la crea el sistema
// (ntf_create_by NULL) y se borra físicamente cuando lleva 90 días leída (job notificationCleanup).
import { prisma } from "../configs/prismaClient.js";
import { logger } from "../configs/logger.config.js";
import { ACTIVE_STATUS } from "../constants/status.constants.js";
import { combineEffective } from "./effectivePermissions.service.js";
import { emitToUser } from "./realtime.service.js";
import { sendPushNotifications } from "./push.service.js";
import { withTransaction } from "./transaction.service.js";

/** Tipos de aviso. Cada uno se amplía también en el CHECK ck_notifications_type (migración). */
export const NOTIFICATION_TYPES = Object.freeze({
  LOT_EXPIRING: "LOT_EXPIRING",
  LOT_EXPIRED: "LOT_EXPIRED",
  LOW_STOCK: "LOW_STOCK",
  EMAIL_FAILED: "EMAIL_FAILED",
  INVOICE_RECEIVED: "INVOICE_RECEIVED",
  INVOICE_MAIL_FAILED: "INVOICE_MAIL_FAILED",
});
export const NOTIFICATION_EVENT = "notification:new";
/** Las leídas se borran pasados estos días. */
export const READ_RETENTION_DAYS = 90;

const TITLE_MAX = 150;
const BODY_MAX = 1000;
const DAY = 24 * 60 * 60 * 1000;

const clip = (text, max) => {
  const value = String(text ?? "").trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

export const toNotificationDto = (row) => ({
  ntfId: row.ntf_id,
  type: row.ntf_type,
  title: row.ntf_title,
  body: row.ntf_body,
  link: row.ntf_link,
  readAt: row.ntf_read_at,
  createdAt: row.ntf_create_at,
});

/**
 * Crea una notificación por destinatario dentro de la transacción del caso de uso.
 * @param items [{ useId, type, title, body, link }]
 * @returns las filas creadas; tras el commit, el llamador hace publishNotifications(filas).
 */
export const createNotifications = async (tx, items) => {
  if (!tx || tx === prisma || typeof tx.tbl_notifications?.create !== "function") {
    throw new Error("createNotifications necesita el tx del caso de uso: la notificación se crea en la misma transacción.");
  }
  const rows = [];
  for (const { useId, type, title, body, link = null } of items) {
    if (!Object.values(NOTIFICATION_TYPES).includes(type)) throw new Error(`Tipo de notificación no registrado: ${type}`);
    rows.push(
      await tx.tbl_notifications.create({
        data: { use_id: useId, ntf_type: type, ntf_title: clip(title, TITLE_MAX), ntf_body: clip(body, BODY_MAX), ntf_link: link, ntf_create_by: null, ntf_update_by: null },
      })
    );
  }
  return rows;
};

/**
 * Emite cada notificación a las pestañas de su destinatario y la envía como push a sus navegadores suscritos
 * (etapa F, sin esperar). Se llama DESPUÉS del commit. Nunca lanza.
 */
export const publishNotifications = (rows) => {
  for (const row of rows ?? []) {
    try {
      emitToUser(row.use_id, NOTIFICATION_EVENT, toNotificationDto(row));
    } catch (err) {
      logger.error(`[notificaciones] No se pudo publicar la ${row.ntf_id}: ${err.message}`);
    }
  }
  // sendPushNotifications nunca rechaza; el catch es por si una versión futura lo hiciera.
  sendPushNotifications(rows).catch((err) => logger.error(`[push] ${err.message}`));
};

/** Usuarios activos con el permiso efectivo (perfil + excepciones, DEC-026): los destinatarios de un aviso. */
export const findUsersWithPermission = async (perId) => {
  const [users, profileRows, exceptions] = await Promise.all([
    prisma.tbl_users.findMany({ where: { sta_id: ACTIVE_STATUS }, select: { use_id: true, pro_id: true } }),
    prisma.tbl_profile_permissions.findMany({ where: { per_id: perId }, select: { pro_id: true } }),
    prisma.tbl_user_permissions.findMany({ where: { per_id: perId }, select: { use_id: true, per_id: true, usp_granted: true } }),
  ]);
  const profiles = new Set(profileRows.map((row) => row.pro_id));
  return users
    .filter((user) => {
      const own = exceptions.filter((row) => row.use_id === user.use_id);
      return combineEffective(profiles.has(user.pro_id) ? [perId] : [], own).has(perId);
    })
    .map((user) => user.use_id);
};

/** Job notificationCleanup: borra las leídas hace más de READ_RETENTION_DAYS días. */
export const deleteOldReadNotifications = async ({ now = new Date() } = {}) => {
  const { count } = await withTransaction((tx) =>
    tx.tbl_notifications.deleteMany({ where: { ntf_read_at: { lt: new Date(now.getTime() - READ_RETENTION_DAYS * DAY) } } })
  );
  return { deleted: count };
};
