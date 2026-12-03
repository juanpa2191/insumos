// Notificaciones de la campana, de autoservicio (SPEC_NOTIFICACIONES, etapa D; DESGLOSE_NOTIFICACIONES_ETAPA_D).
// El destinatario sale siempre de la sesión (useId de req.user), nunca de la petición (ENDPOINT_STANDARD, paso 1).
// Una notificación ajena responde igual que una inexistente: 404.
import { prisma } from "../../../common/configs/prismaClient.js";
import { toNotificationDto } from "../../../common/services/notification.service.js";
import { withTransaction } from "../../../common/services/transaction.service.js";
import { paginate } from "../../../common/utils/pagination.utils.js";
import { notFound } from "../../../common/utils/httpError.utils.js";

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
