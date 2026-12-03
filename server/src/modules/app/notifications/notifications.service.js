// Notificaciones de la campana, de autoservicio (SPEC_NOTIFICACIONES, etapa D; DESGLOSE_NOTIFICACIONES_ETAPA_D).
// El destinatario sale siempre de la sesión (useId de req.user), nunca de la petición (ENDPOINT_STANDARD, paso 1).
// Una notificación ajena responde igual que una inexistente: 404.
import { prisma } from "../../../common/configs/prismaClient.js";
import { toNotificationDto } from "../../../common/services/notification.service.js";
import { getPushConfig as readPushConfig } from "../../../common/services/push.service.js";
import { withTransaction } from "../../../common/services/transaction.service.js";
import { paginate } from "../../../common/utils/pagination.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";

const NOT_FOUND = "No se encontró la notificación.";

/** Las del usuario, más recientes primero; con `unread`, solo las no leídas. */
export const paginationNotifications = async ({ useId, unread, first, rows }) => {
  const where = { use_id: useId, ...(unread ? { ntf_read_at: null } : {}) };
  const page = await paginate(prisma.tbl_notifications, { where, orderBy: { ntf_id: "desc" } }, { first, rows });
  return { ...page, results: page.results.map(toNotificationDto) };
};

/** Conteo para la insignia de la campana. */
export const getUnreadCount = async ({ useId }) => ({
  count: await prisma.tbl_notifications.count({ where: { use_id: useId, ntf_read_at: null } }),
});

/**
 * Marca una como leída con una sentencia condicionada (fija un estado final: repetirla no cambia nada).
 * Si no cambió ninguna fila, distingue "ya estaba leída" (200) de "no es tuya o no existe" (404).
 */
export const readNotification = async ({ ntfId, ctx }) => {
  const now = new Date();
  const { count } = await withTransaction((tx) =>
    tx.tbl_notifications.updateMany({
      where: { ntf_id: ntfId, use_id: ctx.useId, ntf_read_at: null },
      data: { ntf_read_at: now, ntf_update_by: ctx.useId },
    })
  );
  if (count === 0) {
    const own = await prisma.tbl_notifications.count({ where: { ntf_id: ntfId, use_id: ctx.useId } });
    if (own === 0) throw notFound(NOT_FOUND);
  }
  return { message: "Notificación leída." };
};

/** Marca todas las del usuario como leídas. */
export const readAllNotifications = async ({ ctx }) => {
  const now = new Date();
  const { count } = await withTransaction((tx) =>
    tx.tbl_notifications.updateMany({
      where: { use_id: ctx.useId, ntf_read_at: null },
      data: { ntf_read_at: now, ntf_update_by: ctx.useId },
    })
  );
  return { message: count ? "Notificaciones leídas." : "No había notificaciones sin leer.", updated: count };
};

// ── Notificaciones push (DESGLOSE_NOTIFICACIONES_ETAPA_F, F3, F8) ──────────────────────────────────────────

/** Suscripciones por usuario; al pasar el tope se borran las más viejas (navegadores que ya no se usan). */
export const MAX_PUSH_SUBSCRIPTIONS = 10;
const PUSH_DISABLED = "Las notificaciones push no están configuradas en el servidor.";

/** { enabled, publicKey } para que el navegador se suscriba. */
export const getPushConfig = () => readPushConfig();

/**
 * Guarda la suscripción del navegador en la sesión de la petición. Upsert por endpoint (la clave natural UNIQUE):
 * repetirlo deja el mismo resultado, y un navegador que otro usuario usó antes pasa a este usuario y sesión.
 * El usuario y la sesión salen siempre de req.user, nunca del body.
 */
export const savePushSubscription = async ({ endpoint, keys, userAgent, sid, ctx }) => {
  if (!readPushConfig().enabled) throw httpError(503, PUSH_DISABLED);
  await withTransaction(async (tx) => {
    const session = await tx.tbl_sessions.findFirst({ where: { ses_key: sid, use_id: ctx.useId }, select: { ses_id: true } });
    if (!session) throw httpError(401, "La sesión ya no es válida. Vuelve a iniciar sesión.");
    const data = {
      use_id: ctx.useId,
      ses_id: session.ses_id,
      psu_p256dh: keys.p256dh,
      psu_auth: keys.auth,
      psu_user_agent: userAgent ? String(userAgent).slice(0, 255) : null,
      psu_update_by: ctx.useId,
    };
    await tx.tbl_push_subscriptions.upsert({
      where: { psu_endpoint: endpoint },
      create: { ...data, psu_endpoint: endpoint, psu_create_by: ctx.useId },
      update: data,
    });
    const stale = await tx.tbl_push_subscriptions.findMany({
      where: { use_id: ctx.useId },
      orderBy: { psu_id: "desc" },
      skip: MAX_PUSH_SUBSCRIPTIONS,
      select: { psu_id: true },
    });
    if (stale.length) await tx.tbl_push_subscriptions.deleteMany({ where: { psu_id: { in: stale.map((row) => row.psu_id) } } });
  });
  return { message: "Notificaciones activadas en este dispositivo." };
};

/** Quita la suscripción del navegador, solo si es del usuario de la sesión. Si no existe, responde igual. */
export const deletePushSubscription = async ({ endpoint, ctx }) => {
  await withTransaction((tx) => tx.tbl_push_subscriptions.deleteMany({ where: { psu_endpoint: endpoint, use_id: ctx.useId } }));
  return { message: "Notificaciones desactivadas en este dispositivo." };
};
