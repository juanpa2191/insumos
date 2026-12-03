// Autenticación (ADR-0001, DEC-002, DEC-003, DEC-004, DEC-008).
import bcrypt from "bcryptjs";
import { prisma } from "../../common/configs/prismaClient.js";
import { ENV } from "../../common/configs/env.config.js";
import { logger } from "../../common/configs/logger.config.js";
import { parseSettingValue, SETTINGS } from "../../common/constants/settings.constants.js";
import { ACTIVE_STATUS, DELETED_STATUS } from "../../common/constants/status.constants.js";
import { withLockedTransaction, withTransaction } from "../../common/services/transaction.service.js";
import {
  AUDIT_ENTITIES,
  AUDIT_OPERATIONS,
  anonymousContext,
  writeAudit,
  writeAuditEvent,
} from "../../common/services/audit.service.js";
import { createSession, revokeSession, revokeSessionByKey, rotateRefreshToken } from "../../common/services/session.service.js";
import { disconnectSession, disconnectUser } from "../../common/services/realtime.service.js";
import { getEffectivePermissionIds } from "../../common/services/effectivePermissions.service.js";
import { httpError } from "../../common/utils/httpError.utils.js";
import { sendMail } from "../../common/services/mail.service.js";
import {
  generateResetCode,
  hashResetCode,
  MAX_RESET_ATTEMPTS,
  RESET_CODE_TTL_MS,
  RESET_MIN_RESPONSE_MS,
  RESET_RESEND_COOLDOWN_MS,
  sameResetHash,
} from "../../common/utils/resetCode.utils.js";
import { renderResetCodeEmail } from "./resetCodeEmail.js";

export const BCRYPT_ROUNDS = 10;
export const FAILURES_PER_LOCK = 5;
const BASE_LOCK_MS = 15 * 60 * 1000;
const MAX_LOCK_MS = 24 * 60 * 60 * 1000;

// Mismo mensaje para usuario inexistente, contraseña incorrecta, inactivo o bloqueado (DEC-003).
export const INVALID_CREDENTIALS = "Correo o contraseña incorrectos.";

// Hash de relleno: si el usuario no existe se compara igual, para que el tiempo no lo delate.
let dummyHash;
const getDummyHash = () => {
  dummyHash ??= bcrypt.hashSync("relleno-para-tiempo-uniforme-0", BCRYPT_ROUNDS);
  return dummyHash;
};

/** 15 min el primer bloqueo, el doble cada bloqueo siguiente, con tope de 24 h. */
export const lockDurationFor = (lockCount) => Math.min(BASE_LOCK_MS * 2 ** Math.max(lockCount - 1, 0), MAX_LOCK_MS);

const failLogin = async (ctx, recordId, reason) => {
  await writeAuditEvent({
    entity: AUDIT_ENTITIES.AUTH,
    recordId,
    operation: AUDIT_OPERATIONS.LOGIN_FAILED,
    ctx,
    changes: [{ field: "motivo", oldValue: null, newValue: reason }],
  });
  throw httpError(401, INVALID_CREDENTIALS);
};

/** Cuenta un fallo y, cada FAILURES_PER_LOCK fallos seguidos, bloquea la cuenta. */
export const registerFailedLogin = (useId, ctx, reason) =>
  withLockedTransaction({ USUARIO: useId }, async (tx) => {
    const attempts = await tx.tbl_login_attempts.upsert({
      where: { use_id: useId },
      create: { use_id: useId, lat_failed_count: 1 },
      update: { lat_failed_count: { increment: 1 } },
    });
    const changes = [{ field: "motivo", oldValue: null, newValue: reason }];
    await writeAudit(tx, { entity: AUDIT_ENTITIES.AUTH, recordId: useId, operation: AUDIT_OPERATIONS.LOGIN_FAILED, ctx, changes });

    if (attempts.lat_failed_count % FAILURES_PER_LOCK === 0) {
      const lockCount = attempts.lat_lock_count + 1;
      const lockedUntil = new Date(Date.now() + lockDurationFor(lockCount));
      await tx.tbl_login_attempts.update({
        where: { use_id: useId },
        data: { lat_lock_count: lockCount, lat_locked_until: lockedUntil },
      });
      await writeAudit(tx, {
        entity: AUDIT_ENTITIES.AUTH,
        recordId: useId,
        operation: AUDIT_OPERATIONS.ACCOUNT_LOCKED,
        ctx,
        changes: [{ field: "bloqueada_hasta", oldValue: null, newValue: lockedUntil }],
      });
    }
  });

export const login = async ({ email, password, ip, userAgent }) => {
  const ctx = anonymousContext(ip);
  const user = await prisma.tbl_users.findFirst({
    where: { use_email: email, sta_id: { not: DELETED_STATUS } },
    select: { use_id: true, use_password: true, sta_id: true, tbl_login_attempts: true },
  });

  if (!user) {
    await bcrypt.compare(String(password), getDummyHash());
    return failLogin(ctx, null, "Usuario inexistente");
  }

  const lockedUntil = user.tbl_login_attempts?.lat_locked_until;
  if (lockedUntil && lockedUntil > new Date()) {
    // Durante el bloqueo ni la contraseña correcta entra, y el reintento no alarga el bloqueo.
    await bcrypt.compare(String(password), getDummyHash());
    return failLogin(ctx, user.use_id, "Cuenta bloqueada");
  }

  const valid = await bcrypt.compare(String(password), user.use_password);
  if (!valid || user.sta_id !== ACTIVE_STATUS) {
    await registerFailedLogin(user.use_id, ctx, valid ? "Usuario inactivo" : "Contraseña incorrecta");
    throw httpError(401, INVALID_CREDENTIALS);
  }

  const session = await withTransaction(async (tx) => {
    await tx.tbl_login_attempts.deleteMany({ where: { use_id: user.use_id } });
    const created = await createSession(tx, { useId: user.use_id, ip, userAgent });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.AUTH,
      recordId: user.use_id,
      operation: AUDIT_OPERATIONS.LOGIN,
      ctx: { ...ctx, useId: user.use_id },
    });
    return created;
  });

  return { useId: user.use_id, ...session };
};

/** Renueva la sesión con el refresh de la cookie. null → 401. */
export const refresh = ({ refreshToken, ip }) => rotateRefreshToken(refreshToken, { ip });

/** Cierra solo la sesión de este dispositivo. */
export const logout = async ({ sid, useId, ip }) => {
  if (!sid) return;
  await withTransaction(async (tx) => {
    const { count } = await revokeSessionByKey(tx, sid);
    if (count > 0) {
      await writeAudit(tx, {
        entity: AUDIT_ENTITIES.AUTH,
        recordId: useId,
        operation: AUDIT_OPERATIONS.LOGOUT,
        ctx: { ...anonymousContext(ip), useId: useId ?? null },
      });
    }
  });
  // Después del commit: las pestañas de esta sesión dejan de recibir avisos.
  disconnectSession(sid);
};

/** Datos de la sesión para el cliente: usuario, perfil, tema y permisos efectivos. */
export const sessionInfo = async (user) => {
  const [profile, permissions] = await Promise.all([
    prisma.tbl_profiles.findUnique({ where: { pro_id: user.proId }, select: { pro_name: true } }),
    getEffectivePermissionIds(user),
  ]);
  return {
    user: {
      useId: user.useId,
      name: user.name,
      lastname: user.lastname,
      email: user.email,
      proId: user.proId,
      profileName: profile?.pro_name ?? null,
    },
    themeMode: user.themeMode,
    permissions: [...permissions].sort((a, b) => a - b),
  };
};

/** Preferencia visual (DEC-029): no audita ni cambia la autoría (use_update_at se conserva). */
export const updateThemeMode = async ({ useId, themeMode }) => {
  await prisma.$executeRaw`UPDATE tbl_users SET use_theme_mode = ${themeMode}, use_update_at = use_update_at WHERE use_id = ${useId}`;
  return { message: "Tema actualizado." };
};

/**
 * Cambio de la propia contraseña, solo dando la actual (ADR-0001, decisión 12). Cierra las demás
 * sesiones; queda la del dispositivo que la cambió (DEC-002). bcrypt va fuera del bloqueo.
 */
export const updatePassword = async ({ currentPassword, newPassword, ctx, sid }) => {
  const { useId } = ctx;
  const user = await prisma.tbl_users.findUnique({ where: { use_id: useId }, select: { use_password: true } });
  if (!user || !(await bcrypt.compare(String(currentPassword), user.use_password))) {
    throw httpError(400, "La contraseña actual no es correcta.");
  }
  if (currentPassword === newPassword) {
    throw httpError(400, "La contraseña nueva debe ser distinta de la actual.");
  }
  const newHash = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);

  await withLockedTransaction({ USUARIO: useId }, async (tx) => {
    const locked = await tx.tbl_users.findUnique({ where: { use_id: useId }, select: { use_password: true } });
    // Si otra petición cambió la contraseña entre la verificación y el bloqueo, no se pisa.
    if (!locked || locked.use_password !== user.use_password) {
      throw httpError(409, "La contraseña cambió mientras se procesaba. Intenta de nuevo.");
    }
    await tx.tbl_users.update({ where: { use_id: useId }, data: { use_password: newHash, use_update_by: useId } });
    await revokeSession(tx, useId, { exceptSid: sid });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.USER,
      recordId: useId,
      operation: AUDIT_OPERATIONS.PASSWORD_CHANGED,
      ctx,
      changes: [{ field: "use_password", oldValue: null, newValue: null }],
    });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.SESSION,
      recordId: useId,
      operation: AUDIT_OPERATIONS.SESSION_REVOKED,
      ctx,
      changes: [{ field: "motivo", oldValue: null, newValue: "Cambio de la propia contraseña" }],
    });
  });
  disconnectUser(useId, { exceptSid: sid });
  return { message: "Contraseña actualizada. Se cerraron tus otras sesiones." };
};

// — Recuperación de contraseña por correo (DEC-004; SPEC_NOTIFICACIONES, etapa C; DESGLOSE_CORREO_ETAPA_C) —

/** Misma respuesta exista o no la cuenta (ADR-0001, decisión 7). */
export const FORGOT_PASSWORD_MESSAGE = "Si el correo está registrado, te enviamos un código. Revisa tu bandeja de entrada y la de spam.";
/** Un solo mensaje para todo fallo al restaurar (P3): distinguirlos revelaría si la cuenta existe. */
export const INVALID_RESET_CODE = "El código no es válido o venció. Revisa el código o pide uno nuevo.";
const RESET_DONE_MESSAGE = "Contraseña restablecida. Ya puedes iniciar sesión.";
const RESET_CLEANUP_GRACE_MS = 24 * 60 * 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const auditResetEvent = (ctx, recordId, operation, reason) =>
  writeAuditEvent({ entity: AUDIT_ENTITIES.AUTH, recordId, operation, ctx, changes: reason ? [{ field: "motivo", oldValue: null, newValue: reason }] : [] });

/** Nombre visible en el correo: el comercial de Parámetros, o APP_NAME (P11). */
const companyName = async () => {
  const definition = SETTINGS.COMPANY_TRADE_NAME;
  const row = await prisma.tbl_settings.findUnique({ where: { set_key: definition.key }, select: { set_value: true } });
  return parseSettingValue(definition, row?.set_value ?? definition.defaultValue) || ENV.appName;
};

/** Envío directo, fuera de la respuesta y sin reintento (P7). Nunca lanza. */
const sendResetCodeEmail = (to, code) => {
  setImmediate(async () => {
    try {
      const content = renderResetCodeEmail({ code, companyName: await companyName(), minutes: RESET_CODE_TTL_MS / 60_000 });
      await sendMail({ to, ...content });
    } catch (err) {
      logger.error(`[auth] No se pudo enviar el código de recuperación: ${err.message}`);
    }
  });
};

/** Crea o reemplaza el código del usuario bajo su bloqueo. null si sigue en la pausa entre envíos. */
const issueResetCode = (useId, ctx, now) =>
  withLockedTransaction({ USUARIO: useId }, async (tx) => {
    const current = await tx.tbl_password_resets.findUnique({ where: { use_id: useId }, select: { pwr_expires_at: true } });
    const issuedAt = current ? current.pwr_expires_at.getTime() - RESET_CODE_TTL_MS : null;
    if (issuedAt !== null && now.getTime() - issuedAt < RESET_RESEND_COOLDOWN_MS) return null;

    const code = generateResetCode();
    const data = { pwr_code_hash: hashResetCode(useId, code), pwr_expires_at: new Date(now.getTime() + RESET_CODE_TTL_MS), pwr_attempts: 0 };
    await tx.tbl_password_resets.upsert({ where: { use_id: useId }, create: { use_id: useId, ...data }, update: data });
    await writeAudit(tx, { entity: AUDIT_ENTITIES.AUTH, recordId: useId, operation: AUDIT_OPERATIONS.PASSWORD_RESET_REQUESTED, ctx });
    return code;
  });

const requestResetCode = async ({ email, ctx, now }) => {
  const user = await prisma.tbl_users.findFirst({
    where: { use_email: email, sta_id: { not: DELETED_STATUS } },
    select: { use_id: true, use_email: true, sta_id: true },
  });
  if (!user || user.sta_id !== ACTIVE_STATUS) {
    await auditResetEvent(ctx, user?.use_id ?? null, AUDIT_OPERATIONS.PASSWORD_RESET_REQUESTED, user ? "Usuario inactivo: sin código" : "Usuario inexistente: sin código");
    return;
  }
  const code = await issueResetCode(user.use_id, ctx, now);
  if (code === null) {
    await auditResetEvent(ctx, user.use_id, AUDIT_OPERATIONS.PASSWORD_RESET_REQUESTED, "Pedido dentro de la pausa entre envíos: sin código nuevo");
    return;
  }
  sendResetCodeEmail(user.use_email, code);
};

/**
 * "Olvidé mi contraseña": genera y envía un código si la cuenta está activa. Misma respuesta, en
 * cuerpo y en tiempo (piso de 300 ms), exista o no; un error interno tampoco se revela.
 */
export const forgotPassword = async ({ email, ip, now = new Date() }) => {
  const started = Date.now();
  try {
    await requestResetCode({ email, ctx: anonymousContext(ip), now });
  } catch (err) {
    logger.error(`[auth] Falló la solicitud de recuperación: ${err.message}`);
  }
  await sleep(Math.max(0, RESET_MIN_RESPONSE_MS - (Date.now() - started)));
  return { message: FORGOT_PASSWORD_MESSAGE };
};

const failReset = async (ctx, recordId, reason) => {
  await auditResetEvent(ctx, recordId, AUDIT_OPERATIONS.PASSWORD_RESET_FAILED, reason);
  throw httpError(400, INVALID_RESET_CODE);
};

/** Descuenta un intento y lo confirma ANTES de comparar (P2). null: sin código vigente o sin intentos. */
const consumeResetAttempt = (useId, now) =>
  withTransaction(async (tx) => {
    const { count } = await tx.tbl_password_resets.updateMany({
      where: { use_id: useId, pwr_attempts: { lt: MAX_RESET_ATTEMPTS }, pwr_expires_at: { gt: now } },
      data: { pwr_attempts: { increment: 1 } },
    });
    return count === 1 ? tx.tbl_password_resets.findUnique({ where: { use_id: useId } }) : null;
  });

/**
 * Restaurar con el código: cambia la contraseña, borra el código, levanta el bloqueo de login y cierra
 * todas las sesiones (DEC-004). No inicia sesión (P8).
 */
export const resetPassword = async ({ email, code, newPassword, ip, now = new Date() }) => {
  const ctx = anonymousContext(ip);
  const user = await prisma.tbl_users.findFirst({ where: { use_email: email, sta_id: ACTIVE_STATUS }, select: { use_id: true } });
  if (!user) {
    hashResetCode(0, code); // mismo trabajo que con cuenta: el tiempo no la delata
    return failReset(ctx, null, "Usuario inexistente o inactivo");
  }
  const useId = user.use_id;

  const reset = await consumeResetAttempt(useId, now);
  if (!reset) return failReset(ctx, useId, "Sin código vigente o intentos agotados");
  if (!sameResetHash(reset.pwr_code_hash, hashResetCode(useId, code))) {
    return failReset(ctx, useId, `Código incorrecto (intento ${reset.pwr_attempts} de ${MAX_RESET_ATTEMPTS})`);
  }

  const newHash = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);
  await withLockedTransaction({ USUARIO: useId }, async (tx) => {
    // El mismo código sigue vigente: otra petición pudo usarlo o reemplazarlo mientras tanto.
    const { count } = await tx.tbl_password_resets.deleteMany({ where: { use_id: useId, pwr_code_hash: reset.pwr_code_hash } });
    if (count !== 1) throw httpError(400, INVALID_RESET_CODE);
    await tx.tbl_users.update({ where: { use_id: useId }, data: { use_password: newHash, use_update_by: null } });
    await tx.tbl_login_attempts.deleteMany({ where: { use_id: useId } });
    await revokeSession(tx, useId);
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.USER,
      recordId: useId,
      operation: AUDIT_OPERATIONS.PASSWORD_RESET,
      ctx,
      changes: [{ field: "use_password", oldValue: null, newValue: null }],
    });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.SESSION,
      recordId: useId,
      operation: AUDIT_OPERATIONS.SESSION_REVOKED,
      ctx,
      changes: [{ field: "motivo", oldValue: null, newValue: "Contraseña restablecida con código" }],
    });
  });
  disconnectUser(useId);
  return { message: RESET_DONE_MESSAGE };
};

/** Job passwordResetCleanup: borra los códigos vencidos hace más de un día (registro transitorio). */
export const deleteExpiredResetCodes = async ({ now = new Date() } = {}) => {
  const { count } = await withTransaction((tx) =>
    tx.tbl_password_resets.deleteMany({ where: { pwr_expires_at: { lt: new Date(now.getTime() - RESET_CLEANUP_GRACE_MS) } } })
  );
  return { deleted: count };
};
