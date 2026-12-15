// Límite general de /api por IP (DEC-011) y límite estricto de autenticación (DEC-003).
import rateLimit from "express-rate-limit";

const limited = (message) => (_req, res) => res.status(429).json({ success: false, message });

export const apiRateLimit = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 1000,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limited("Demasiadas peticiones. Espera unos minutos."),
});

// Lector de facturas (DESGLOSE_LECTURA_FOTO): 30 lecturas cada 15 minutos por usuario (ya autenticado).
export const invoiceReadRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => `user:${req.user?.useId}`,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limited("Demasiadas lecturas de facturas. Espera unos minutos."),
});

// Soportes de pago (SPEC_PAGOS_PROVEEDORES): 60 archivos cada 15 minutos por usuario.
export const attachmentUploadRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => `user:${req.user?.useId}`,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limited("Subiste muchos archivos seguidos. Espera unos minutos."),
});

// "Revisar correo ahora" (SPEC_FACTURAS_CORREO): 6 cada 15 minutos por usuario; el job ya revisa solo.
export const invoiceMailCheckRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6,
  keyGenerator: (req) => `user:${req.user?.useId}`,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limited("Ya revisaste el correo varias veces. Espera unos minutos."),
});

// 10 fallos cada 15 minutos por IP en /api/auth/*; los aciertos no cuentan.
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limited("Demasiados intentos. Espera unos minutos antes de volver a intentar."),
});

// Pedir código de recuperación (DEC-004; DESGLOSE_CORREO_ETAPA_C, P4): 5 por IP cada 15 minutos,
// contando todas las peticiones. "Olvidé" siempre responde 200, así que authRateLimit no lo frenaría.
export const passwordResetRequestRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: limited("Demasiadas solicitudes de código. Espera unos minutos antes de volver a intentar."),
});
