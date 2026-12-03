// Bandeja de salida de correo (DEC-041; SPEC_NOTIFICACIONES, etapa A).
//
// 1. El caso de uso encola el correo con enqueueEmail(tx, …) DENTRO de su transacción.
// 2. Después del commit llama a dispatchEmail(emoId): se envía en segundo plano.
// 3. El job emailOutbox (src/cron) reintenta lo pendiente con processDueEmails().
//
// Estados: PENDING → SENDING (reserva) → SENT | FAILED. La reserva es un updateMany condicionado:
// si el envío inmediato y el job toman el mismo correo, solo uno cambia la fila y solo ese envía.
// El SMTP nunca se llama dentro de una transacción: reservar y cerrar son dos transacciones cortas.
// El cuerpo y los adjuntos no se guardan: el constructor de cada tipo los arma al enviar.
import { prisma } from "../configs/prismaClient.js";
import { logger } from "../configs/logger.config.js";
import { withTransaction } from "./transaction.service.js";
import { describeMailError, sendMail } from "./mail.service.js";

/** Tipos de correo. Cada uno se amplía también en el CHECK ck_email_outbox_kind (migración). */
export const EMAIL_KINDS = Object.freeze({ CHARGE_ACCOUNT: "CHARGE_ACCOUNT" });
export const EMAIL_STATES = Object.freeze({ PENDING: "PENDING", SENDING: "SENDING", SENT: "SENT", FAILED: "FAILED" });
export const MAX_EMAIL_ATTEMPTS = 5;
/** Espera antes del intento 2, 3, 4 y 5, en minutos. */
export const RETRY_DELAYS_MIN = Object.freeze([1, 5, 15, 60]);
/** Una reserva más vieja que esto es de un proceso que murió enviando: se puede retomar. */
export const STALE_CLAIM_MIN = 10;

const MINUTE = 60_000;
const builders = new Map();

/**
 * Registra el constructor de un tipo: build(refId) → { html, text, attachments }.
 * El módulo dueño del documento lo registra al cargarse (etapa B: la cuenta de cobro).
 */
export const registerEmailKind = (kind, build) => {
  if (!Object.values(EMAIL_KINDS).includes(kind)) throw new Error(`Tipo de correo no registrado en EMAIL_KINDS: ${kind}`);
  builders.set(kind, build);
};

/** Para los tests. */
export const clearEmailKinds = () => builders.clear();

let failedHandler = (row) =>
  logger.warn(`[mail] Correo ${row.emo_id} (${row.emo_kind} ${row.emo_ref_id}) falló ${row.emo_attempts} veces: ${row.emo_last_error}`);

/** Qué hacer cuando un correo agota los intentos (la etapa D crea la notificación a quien lo pidió). */
export const setEmailFailedHandler = (handler) => {
  failedHandler = handler;
};

/**
 * Encola un correo dentro de la transacción del caso de uso.
 * @returns la fila creada; tras el commit, el llamador hace dispatchEmail(row.emo_id).
 */
export const enqueueEmail = async (tx, { kind, refId, to, cc = null, subject, createdBy = null, idempotencyKey = null, idempotencyHash = null, now = new Date() }) => {
  if (!tx || tx === prisma || typeof tx.tbl_email_outbox?.create !== "function") {
    throw new Error("enqueueEmail necesita el tx del caso de uso: el correo se encola en la misma transacción.");
  }
  if (!Object.values(EMAIL_KINDS).includes(kind)) throw new Error(`Tipo de correo no registrado en EMAIL_KINDS: ${kind}`);
  return tx.tbl_email_outbox.create({
    data: {
      emo_kind: kind,
      emo_ref_id: refId,
      emo_to: to,
      emo_cc: cc || null,
      emo_subject: subject,
      emo_state: EMAIL_STATES.PENDING,
      // Truncado al segundo: la columna es datetime sin fracción y MySQL redondea; con x.5 s o más quedaría
      // en el segundo siguiente y el envío inmediato (dispatchEmail) no lo vería vencido.
      emo_next_attempt_at: new Date(Math.floor(now.getTime() / 1000) * 1000),
      emo_idempotency_key: idempotencyKey,
      emo_idempotency_hash: idempotencyHash,
      emo_create_by: createdBy,
      emo_update_by: createdBy,
    },
  });
};

/** Condición de "se puede enviar ahora": pendiente o fallido con intentos y espera vencida, o reserva abandonada. */
const dueWhere = (now) => ({
  OR: [
    { emo_state: { in: [EMAIL_STATES.PENDING, EMAIL_STATES.FAILED] }, emo_attempts: { lt: MAX_EMAIL_ATTEMPTS }, emo_next_attempt_at: { lte: now } },
    { emo_state: EMAIL_STATES.SENDING, emo_claimed_at: { lt: new Date(now.getTime() - STALE_CLAIM_MIN * MINUTE) } },
  ],
});

const claim = (emoId, now) =>
  withTransaction(async (tx) => {
    const { count } = await tx.tbl_email_outbox.updateMany({
      where: { emo_id: emoId, ...dueWhere(now) },
      data: { emo_state: EMAIL_STATES.SENDING, emo_claimed_at: now, emo_update_by: null },
    });
    return count === 1 ? tx.tbl_email_outbox.findUnique({ where: { emo_id: emoId } }) : null;
  });

const finish = (emoId, data) =>
  withTransaction((tx) =>
    tx.tbl_email_outbox.update({
      where: { emo_id: emoId },
      data: { ...data, emo_claimed_at: null, emo_update_by: null },
    })
  );

const buildMessage = async (row) => {
  const build = builders.get(row.emo_kind);
  if (!build) throw new Error(`No hay constructor registrado para el tipo de correo ${row.emo_kind}.`);
  const content = await build(row.emo_ref_id);
  return { to: row.emo_to, cc: row.emo_cc, subject: row.emo_subject, ...content };
};

/**
 * Reserva, arma y envía un correo; deja la fila en SENT o FAILED. Nunca lanza.
 * @returns el estado final, o null si no se pudo reservar (otro proceso lo tomó o no estaba vencido).
 */
export const processEmail = async (emoId, { now = new Date() } = {}) => {
  let row;
  try {
    row = await claim(emoId, now);
  } catch (err) {
    logger.error(`[mail] No se pudo reservar el correo ${emoId}: ${err.message}`);
    return null;
  }
  if (!row) return null;

  const attempts = row.emo_attempts + 1;
  try {
    const result = await sendMail(await buildMessage(row));
    await finish(emoId, {
      emo_state: EMAIL_STATES.SENT,
      emo_attempts: attempts,
      emo_sent_at: new Date(),
      emo_preview: result.preview,
      emo_message_id: result.messageId ? String(result.messageId).slice(0, 250) : null,
      emo_last_error: null,
      emo_next_attempt_at: null,
    });
    return EMAIL_STATES.SENT;
  } catch (err) {
    const exhausted = attempts >= MAX_EMAIL_ATTEMPTS;
    const lastError = describeMailError(err);
    try {
      const updated = await finish(emoId, {
        emo_state: EMAIL_STATES.FAILED,
        emo_attempts: attempts,
        emo_last_error: lastError,
        emo_next_attempt_at: exhausted ? null : new Date(now.getTime() + RETRY_DELAYS_MIN[attempts - 1] * MINUTE),
      });
      if (exhausted) await failedHandler(updated);
      else logger.warn(`[mail] Correo ${emoId}: intento ${attempts} de ${MAX_EMAIL_ATTEMPTS} falló: ${lastError}`);
    } catch (finishErr) {
      // La reserva vence en STALE_CLAIM_MIN y el job lo retoma.
      logger.error(`[mail] No se pudo registrar el fallo del correo ${emoId}: ${finishErr.message}`);
    }
    return EMAIL_STATES.FAILED;
  }
};

/** Envía en segundo plano. Se llama DESPUÉS del commit, nunca dentro de la transacción. */
export const dispatchEmail = (emoId) => {
  setImmediate(() => {
    processEmail(emoId).catch((err) => logger.error(`[mail] Correo ${emoId}: ${err.message}`));
  });
};

/** Job emailOutbox: procesa, uno a uno, los correos vencidos. */
export const processDueEmails = async ({ now = new Date(), limit = 20 } = {}) => {
  const due = await prisma.tbl_email_outbox.findMany({
    where: dueWhere(now),
    orderBy: { emo_id: "asc" },
    take: limit,
    select: { emo_id: true },
  });
  const results = { sent: 0, failed: 0, skipped: 0 };
  for (const { emo_id: emoId } of due) {
    const state = await processEmail(emoId, { now });
    if (state === EMAIL_STATES.SENT) results.sent += 1;
    else if (state === EMAIL_STATES.FAILED) results.failed += 1;
    else results.skipped += 1;
  }
  return results;
};
