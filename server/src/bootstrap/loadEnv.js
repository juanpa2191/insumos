// Carga server/.env. En desarrollo, si no existe, lo crea desde .env.template generando los
// secretos (JWT_SECRET, SEED_ADMIN_PASSWORD), para que el primer arranque sea solo `npm run dev`
// (DEC-037). Nunca hay un secreto por defecto en el código (ADR-0001, decisión 6): se generan al azar
// y quedan solo en el .env local.
//
// Se importa primero en server.js, prisma.config.js, prisma/seed.js y scripts/: así las variables
// existen antes de que cualquier otro módulo lea process.env.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_PATH = path.join(SERVER_ROOT, ".env");
const TEMPLATE_PATH = path.join(SERVER_ROOT, ".env.template");

const GENERATED_SECRETS = {
  JWT_SECRET: () => crypto.randomBytes(48).toString("base64url"),
  SEED_ADMIN_PASSWORD: () => `${crypto.randomBytes(9).toString("base64url")}9a`,
};

const fillGeneratedSecrets = (content) =>
  content
    .split(/\r?\n/)
    .map((line) => {
      const match = /^([A-Z0-9_]+)=\s*$/.exec(line);
      const generate = match && GENERATED_SECRETS[match[1]];
      return generate ? `${match[1]}=${generate()}` : line;
    })
    .join("\n");

const createEnvFromTemplate = () => {
  if (!fs.existsSync(TEMPLATE_PATH)) {
    throw new Error("Falta server/.env.template: no se puede crear server/.env.");
  }
  fs.writeFileSync(ENV_PATH, fillGeneratedSecrets(fs.readFileSync(TEMPLATE_PATH, "utf8")), { mode: 0o600 });
  console.warn(
    "[env] Se creó server/.env desde .env.template con secretos generados. " +
      "Revisa DATABASE_URL; el usuario administrador inicial está en SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD."
  );
};

/**
 * Par de claves VAPID para Web Push (P-256), en base64url: la pública sin comprimir (65 bytes) y la privada (32).
 * Es el formato de `npx web-push generate-vapid-keys`.
 */
export const generateVapidKeys = () => {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" });
  const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  return { publicKey: publicKey.toString("base64url"), privateKey: jwk.d };
};

/**
 * Solo desarrollo (DESGLOSE_NOTIFICACIONES_ETAPA_F, F7): si el .env no tiene claves VAPID, genera el par y lo
 * escribe, también en un .env creado antes de existir el push. En producción nunca: cambiar las claves anula
 * todas las suscripciones.
 */
const ensureVapidKeys = () => {
  if (process.env.NODE_ENV === "production") return;
  const content = fs.readFileSync(ENV_PATH, "utf8");
  if (/^VAPID_PUBLIC_KEY=\S+/m.test(content) || /^VAPID_PRIVATE_KEY=\S+/m.test(content)) return;
  const { publicKey, privateKey } = generateVapidKeys();
  const values = { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey };
  let next = content;
  for (const [name, value] of Object.entries(values)) {
    const empty = new RegExp(`^${name}=[ \\t]*$`, "m");
    next = empty.test(next) ? next.replace(empty, `${name}=${value}`) : `${next.trimEnd()}\n${name}=${value}\n`;
  }
  fs.writeFileSync(ENV_PATH, next, { mode: 0o600 });
  console.warn("[env] Se generaron claves VAPID para las notificaciones push en server/.env (solo desarrollo).");
};

// En tests el entorno lo fija test/helpers/setupEnv.js: no se crea ni se lee .env.
// En producción las variables llegan del entorno del proceso (Railway, DEC-043) o de un server/.env
// hecho a mano: nunca se genera, y lo que falte lo rechaza env.config.js al arrancar.
if (process.env.NODE_ENV === "production") {
  if (fs.existsSync(ENV_PATH)) dotenv.config({ path: ENV_PATH, quiet: true });
} else if (process.env.NODE_ENV !== "test") {
  if (!fs.existsSync(ENV_PATH)) createEnvFromTemplate();
  ensureVapidKeys();
  dotenv.config({ path: ENV_PATH, quiet: true });
}
