// Procesos programados (ARCHITECTURE, "Procesos automáticos"; DEC-041). Horarios en UTC.
// server.js los arranca salvo en development y test; para probar uno a mano: npm run job -- <nombre>.
// Un job que escribe sigue las reglas de un endpoint (transacción de la utilidad, autor de sistema).
import cron from "node-cron";
import { logger } from "../common/configs/logger.config.js";
import { processDueEmails } from "../common/services/emailOutbox.service.js";
import { deleteOldReadNotifications } from "../common/services/notification.service.js";
import { deleteExpiredResetCodes } from "../modules/auth/auth.service.js";
import { runLotExpiryAlerts } from "../modules/inventory/stock/stockAlerts.js";
import { runInvoiceMailJob } from "../modules/purchasing/receivedInvoices/invoiceMail.service.js";
import "../modules/main.emails.js";

// Horario de cada job: variable CRON_<JOB> del .env, o el valor por defecto de aquí (STACK.md).
const scheduleFrom = (variable, fallback) => (process.env[variable] ?? "").trim() || fallback;

export const CRON_JOBS = Object.freeze([
  // Reintenta los correos pendientes o fallidos de la bandeja de salida.
  Object.freeze({ name: "emailOutbox", schedule: scheduleFrom("CRON_EMAIL_OUTBOX", "*/5 * * * *"), handler: () => processDueEmails() }),
  // Borra los códigos de recuperación vencidos hace más de un día (DEC-004).
  Object.freeze({ name: "passwordResetCleanup", schedule: scheduleFrom("CRON_PASSWORD_RESET_CLEANUP", "17 * * * *"), handler: () => deleteExpiredResetCodes() }),
  // Borra las notificaciones leídas hace más de 90 días (SPEC_NOTIFICACIONES, etapa D).
  Object.freeze({ name: "notificationCleanup", schedule: scheduleFrom("CRON_NOTIFICATION_CLEANUP", "30 12 * * *"), handler: () => deleteOldReadNotifications() }),
  // Avisa los lotes con existencia que entraron en aviso de vencimiento o vencieron (SPEC_NOTIFICACIONES, etapa E).
  // 12:00 UTC = 7:00 a. m. en Colombia.
  Object.freeze({ name: "lotExpiry", schedule: scheduleFrom("CRON_LOT_EXPIRY", "0 12 * * *"), handler: () => runLotExpiryAlerts() }),
  // Trae las facturas electrónicas del buzón y las deja por verificar (SPEC_FACTURAS_CORREO). Apagado sin credencial.
  Object.freeze({ name: "invoiceMail", schedule: scheduleFrom("CRON_INVOICE_MAIL", "*/10 * * * *"), handler: () => runInvoiceMailJob() }),
]);

const findJob = (name) => {
  const job = CRON_JOBS.find((candidate) => candidate.name === name);
  if (!job) throw new Error(`No existe el job "${name}". Disponibles: ${CRON_JOBS.map((j) => j.name).join(", ")}.`);
  return job;
};

/** Corre un job una vez y devuelve su resultado. */
export const runJob = async (name) => findJob(name).handler();

/** Registra todos los jobs. noOverlap: una corrida no empieza si la anterior sigue. Un horario inválido no arranca. */
export const startCronJobs = () => {
  for (const job of CRON_JOBS) {
    if (!cron.validate(job.schedule)) throw new Error(`Horario inválido para el job ${job.name}: "${job.schedule}".`);
  }
  return CRON_JOBS.map((job) =>
    cron.schedule(
      job.schedule,
      async () => {
        try {
          const result = await job.handler();
          logger.info(`[cron] ${job.name}: ${JSON.stringify(result ?? {})}`);
        } catch (err) {
          logger.error(`[cron] ${job.name} falló: ${err.stack || err.message}`);
        }
      },
      { name: job.name, timezone: "Etc/UTC", noOverlap: true }
    )
  );
};
