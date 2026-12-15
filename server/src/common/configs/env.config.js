// Configuración validada del entorno. Un valor obligatorio ausente o inválido hace fallar el
// arranque (ADR-0001, decisión 6; DEC-002: un JWT_REFRESH_EXPIRES_IN inválido hace fallar el arranque).
import "../../bootstrap/loadEnv.js";

const DURATION_UNITS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** Convierte "15m", "7d", "12h" o "30s" a milisegundos. Lanza si el formato no es válido. */
export const parseDuration = (value, name) => {
  const match = /^(\d+)\s*([smhd])$/.exec(String(value ?? "").trim());
  if (!match || Number(match[1]) <= 0) {
    throw new Error(`${name} inválido: "${value}". Usa un número con unidad s, m, h o d (por ejemplo 15m o 7d).`);
  }
  return Number(match[1]) * DURATION_UNITS[match[2]];
};

const required = (name) => {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Falta la variable de entorno ${name} en server/.env.`);
  }
  return value.trim();
};

const isProduction = process.env.NODE_ENV === "production";

// Correo (SPEC_NOTIFICACIONES, DEC-041). Sin SMTP_HOST el correo queda en modo vista previa: no sale
// nada y el mensaje se guarda en server/logs/mail/.
const optional = (name) => (process.env[name] ?? "").trim();

const readMailConfig = () => {
  const host = optional("SMTP_HOST");
  const port = Number(optional("SMTP_PORT") || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`SMTP_PORT inválido: "${process.env.SMTP_PORT}". Usa un puerto entre 1 y 65535 (465 o 587).`);
  }
  const from = optional("MAIL_FROM");
  if (host && !from) {
    throw new Error("Falta MAIL_FROM en server/.env: el remitente es obligatorio cuando hay SMTP_HOST.");
  }
  return Object.freeze({
    host,
    port,
    secure: optional("SMTP_SECURE") ? optional("SMTP_SECURE") === "true" : port === 465,
    user: optional("SMTP_USER"),
    pass: optional("SMTP_PASS"),
    from: from || `${process.env.APP_NAME || "insumos-medicos"} <no-reply@localhost>`,
    configured: Boolean(host),
  });
};

// Notificaciones push (DESGLOSE_NOTIFICACIONES_ETAPA_F, F7). Sin claves VAPID el push queda apagado (como el
// correo sin SMTP); una clave sola es un error. En producción el asunto (mailto: o https:) es obligatorio:
// Safari rechaza un asunto de localhost.
const readPushConfig = () => {
  const publicKey = optional("VAPID_PUBLIC_KEY");
  const privateKey = optional("VAPID_PRIVATE_KEY");
  if (Boolean(publicKey) !== Boolean(privateKey)) {
    throw new Error("Las notificaciones push necesitan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY juntas en server/.env.");
  }
  const configured = Boolean(publicKey);
  const subject = optional("VAPID_SUBJECT");
  if (configured && isProduction && !subject) {
    throw new Error("Falta VAPID_SUBJECT en server/.env (mailto:correo@dominio o https://dominio): es obligatorio con las claves VAPID.");
  }
  if (subject && !/^(mailto:|https:\/\/)\S+$/.test(subject)) {
    throw new Error(`VAPID_SUBJECT inválido: "${subject}". Usa mailto:correo@dominio o https://dominio.`);
  }
  return Object.freeze({ publicKey, privateKey, subject: subject || "mailto:soporte@insumos-medicos.dev", configured });
};

// Buzón de facturas de los proveedores (docs/specs/SPEC_FACTURAS_CORREO.md). Sin usuario y clave la lectura
// queda apagada; uno solo es un error. La clave de aplicación de Google se copia con espacios: se quitan.
const readInvoiceMailConfig = () => {
  const user = optional("INVOICE_MAIL_USER");
  const password = optional("INVOICE_MAIL_PASSWORD").replace(/\s+/g, "");
  if (Boolean(user) !== Boolean(password)) {
    throw new Error("El buzón de facturas necesita INVOICE_MAIL_USER e INVOICE_MAIL_PASSWORD juntos en server/.env.");
  }
  const port = Number(optional("INVOICE_MAIL_PORT") || 993);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`INVOICE_MAIL_PORT inválido: "${process.env.INVOICE_MAIL_PORT}". Usa un puerto entre 1 y 65535 (993).`);
  }
  return Object.freeze({ host: optional("INVOICE_MAIL_HOST") || "imap.gmail.com", port, user, password, configured: Boolean(user) });
};

const jwtSecret = required("JWT_SECRET");
if (jwtSecret.length < 32) {
  throw new Error("JWT_SECRET debe tener al menos 32 caracteres.");
}

export const ENV = Object.freeze({
  isProduction,
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 4000,
  appName: process.env.APP_NAME || "insumos-medicos",
  databaseUrl: required("DATABASE_URL"),
  dbAutoSetup: !isProduction && process.env.DB_AUTO_SETUP !== "false",
  dbConnectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  jwtSecret,
  accessTtlMs: parseDuration(process.env.JWT_EXPIRES_IN || "15m", "JWT_EXPIRES_IN"),
  refreshTtlMs: parseDuration(process.env.JWT_REFRESH_EXPIRES_IN || "7d", "JWT_REFRESH_EXPIRES_IN"),
  corsOrigins: (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  mail: readMailConfig(),
  push: readPushConfig(),
  invoiceMail: readInvoiceMailConfig(),
});
