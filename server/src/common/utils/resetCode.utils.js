// Código de recuperación de contraseña (DEC-004; ADR-0001, decisión 8). En la BD solo se guarda su
// HMAC-SHA256 ligado al usuario: con la tabla filtrada no se recupera el código ni se reusa en otra cuenta.
import crypto from "node:crypto";
import { ENV } from "../configs/env.config.js";

export const RESET_CODE_TTL_MS = 15 * 60 * 1000;
export const MAX_RESET_ATTEMPTS = 5;
/** Un código pedido hace menos de esto no se reemplaza ni se reenvía (DESGLOSE_CORREO_ETAPA_C, P4). */
export const RESET_RESEND_COOLDOWN_MS = 60 * 1000;
/** Piso de duración de "olvidé mi contraseña": exista o no la cuenta, tarda lo mismo (DEC-004). */
export const RESET_MIN_RESPONSE_MS = 300;

// Clave propia derivada de JWT_SECRET: un HMAC de la tabla no sirve como firma de un token.
const resetKey = crypto.createHmac("sha256", ENV.jwtSecret).update("password-reset").digest();

/** 6 dígitos con CSPRNG, con ceros a la izquierda ("004821"). */
export const generateResetCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");

/** HMAC del código ligado al usuario (64 caracteres hex). */
export const hashResetCode = (useId, code) => crypto.createHmac("sha256", resetKey).update(`${useId}:${code}`).digest("hex");

/** Comparación en tiempo constante de dos hashes hex. */
export const sameResetHash = (a, b) => {
  const left = Buffer.from(String(a ?? ""), "hex");
  const right = Buffer.from(String(b ?? ""), "hex");
  return left.length === 32 && right.length === 32 && crypto.timingSafeEqual(left, right);
};
