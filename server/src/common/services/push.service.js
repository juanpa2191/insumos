// Notificaciones push (Web Push) (DESGLOSE_NOTIFICACIONES_ETAPA_F, F2–F6). publishNotifications las envía
// DESPUÉS del commit, sin esperar: un servicio de push caído no frena ni deshace nada (la campana ya tiene el
// aviso). Sin claves VAPID (ENV.push.configured falso) no hace nada.
//
// El servidor hace un POST al endpoint que guardó el navegador: solo se aceptan los servicios de push conocidos
// (isAllowedPushEndpoint), nunca una URL cualquiera (SSRF).
import { sendNotification } from "web-push";
import { prisma } from "../configs/prismaClient.js";
import { ENV } from "../configs/env.config.js";
import { logger } from "../configs/logger.config.js";
import { ACTIVE_STATUS } from "../constants/status.constants.js";

/** Hosts exactos y sufijos de los servicios de push de Chrome/Edge (FCM), Firefox, Safari y Windows. */
const PUSH_HOSTS = Object.freeze(["fcm.googleapis.com", "updates.push.services.mozilla.com"]);
const PUSH_HOST_SUFFIXES = Object.freeze([".push.apple.com", ".notify.windows.com", ".push.services.mozilla.com"]);

/** Un día: un aviso que no se pudo entregar en ese tiempo ya no sirve como push (sigue en la campana). */
export const PUSH_TTL_SECONDS = 24 * 60 * 60;
const PUSH_TIMEOUT_MS = 10_000;
/** El servicio de push dice que la suscripción ya no existe: se borra. */
const GONE_STATUS = new Set([404, 410]);

/** true si la URL es https, sin puerto ni credenciales, y su host es un servicio de push conocido. */
export const isAllowedPushEndpoint = (value) => {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
};

/** Lo que el cliente necesita para suscribirse. */
export const getPushConfig = () => ({
  enabled: ENV.push.configured,
  publicKey: ENV.push.configured ? ENV.push.publicKey : null,
});

/** Contenido del push: el DTO de la campana sin fechas (F6). El navegador lo recibe cifrado. */
const toPushPayload = (row) =>
  JSON.stringify({ ntfId: row.ntf_id, type: row.ntf_type, title: row.ntf_title, body: row.ntf_body, link: row.ntf_link });

const sendOne = async (subscription, payload) => {
  try {
    await sendNotification(
      { endpoint: subscription.psu_endpoint, keys: { p256dh: subscription.psu_p256dh, auth: subscription.psu_auth } },
      payload,
      {
        vapidDetails: { subject: ENV.push.subject, publicKey: ENV.push.publicKey, privateKey: ENV.push.privateKey },
        TTL: PUSH_TTL_SECONDS,
        urgency: "normal",
        timeout: PUSH_TIMEOUT_MS,
      }
    );
  } catch (err) {
    if (GONE_STATUS.has(err?.statusCode)) {
      // Fuera de transacción a propósito: es una sola sentencia de limpieza, repetirla no cambia nada.
      await prisma.tbl_push_subscriptions.deleteMany({ where: { psu_id: subscription.psu_id } });
      return;
    }
    logger.warn(`[push] No se pudo enviar a la suscripción ${subscription.psu_id} (${err?.statusCode ?? err?.message}).`);
  }
};

/**
 * Envía cada notificación a los navegadores suscritos de su destinatario, solo con la sesión viva y el usuario
 * activo (F2). Se llama después del commit. Nunca lanza.
 */
export const sendPushNotifications = async (rows) => {
  if (!ENV.push.configured || !rows?.length) return;
  try {
    const useIds = [...new Set(rows.map((row) => row.use_id))];
    const subscriptions = await prisma.tbl_push_subscriptions.findMany({
      where: {
        use_id: { in: useIds },
        tbl_sessions: { ses_expires_at: { gt: new Date() } },
        tbl_users: { sta_id: ACTIVE_STATUS },
      },
      select: { psu_id: true, use_id: true, psu_endpoint: true, psu_p256dh: true, psu_auth: true },
    });
    const sends = [];
    for (const row of rows) {
      const payload = toPushPayload(row);
      for (const subscription of subscriptions) {
        if (subscription.use_id === row.use_id) sends.push(sendOne(subscription, payload));
      }
    }
    await Promise.all(sends);
  } catch (err) {
    logger.error(`[push] No se pudieron enviar las notificaciones push: ${err.message}`);
  }
};
