// Registra el constructor de cada tipo de correo de la bandeja de salida (DEC-041) y qué pasa cuando uno
// agota los intentos. Lo importan server.js y src/cron/index.js: todo proceso que envía correos lo necesita.
import { EMAIL_KINDS, MAX_EMAIL_ATTEMPTS, registerEmailKind, setEmailFailedHandler } from "../common/services/emailOutbox.service.js";
import { NOTIFICATION_TYPES, createNotifications, publishNotifications } from "../common/services/notification.service.js";
import { withTransaction } from "../common/services/transaction.service.js";
import { logger } from "../common/configs/logger.config.js";
import { buildChargeAccountEmail } from "./billing/documents/chargeAccountEmail.js";

registerEmailKind(EMAIL_KINDS.CHARGE_ACCOUNT, buildChargeAccountEmail);

/** Enlace de la campana según el tipo de correo. */
const EMAIL_LINKS = Object.freeze({ [EMAIL_KINDS.CHARGE_ACCOUNT]: "/billing/documents" });

/**
 * Correo agotado (SPEC_NOTIFICACIONES, "Bandeja de salida"): avisa en la campana a quien pidió el envío.
 * Sin autor (un correo del sistema) solo queda en el log.
 */
export const notifyEmailFailed = async (row) => {
  logger.warn(`[mail] Correo ${row.emo_id} (${row.emo_kind} ${row.emo_ref_id}) falló ${row.emo_attempts} veces: ${row.emo_last_error}`);
  if (!row.emo_create_by) return [];
  const created = await withTransaction((tx) =>
    createNotifications(tx, [
      {
        useId: row.emo_create_by,
        type: NOTIFICATION_TYPES.EMAIL_FAILED,
        title: "No se pudo enviar un correo",
        body: `«${row.emo_subject}» a ${row.emo_to} no se envió tras ${MAX_EMAIL_ATTEMPTS} intentos: ${row.emo_last_error ?? "error desconocido"}.`,
        link: EMAIL_LINKS[row.emo_kind] ?? null,
      },
    ])
  );
  publishNotifications(created);
  return created;
};

setEmailFailedHandler(notifyEmailFailed);
