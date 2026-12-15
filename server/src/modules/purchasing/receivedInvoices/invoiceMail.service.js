// Lectura del buzón de facturas (docs/specs/SPEC_FACTURAS_CORREO.md): qué correos traen una factura de la
// empresa, cuáles entran y qué queda anotado de cada uno. La red va fuera de la transacción; cada correo se
// guarda en la suya. Recibir una factura nunca toca el inventario.
import { prisma } from "../../../common/configs/prismaClient.js";
import { ENV } from "../../../common/configs/env.config.js";
import { logger } from "../../../common/configs/logger.config.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { SETTINGS } from "../../../common/constants/settings.constants.js";
import { anonymousContext, AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { createNotifications, findUsersWithPermission, NOTIFICATION_TYPES, publishNotifications } from "../../../common/services/notification.service.js";
import { withTransaction } from "../../../common/services/transaction.service.js";
import { httpError } from "../../../common/utils/httpError.utils.js";
import { getSettingValue } from "../../app/settings/settings.service.js";
import { InvoiceFileError, readReceivedInvoices, XML_MESSAGES } from "../purchases/invoiceReader/invoiceXml.js";
import { withInvoiceMailbox } from "./invoiceMailbox.js";
import { isCompanyNit, mainResult, MAIL_RESULTS, MESSAGES, searchSince, STATES } from "./receivedInvoicesTerms.js";

const RECIPIENT_PERMISSION = PERMISSIONS.purchasing.purchases.create;
export const RECEIVED_LINK = "/purchasing/purchases?tab=received";
export const MAX_MAILS_PER_RUN = 50;
/** Fallos seguidos antes de avisar, y cada cuánto se repite el aviso. */
export const FAILURES_TO_NOTIFY = 3;
const NOTIFY_EVERY_MS = 24 * 60 * 60 * 1000;
const SUMMARY_LINES = 10;

// Estado de la última revisión, en memoria: solo informa. Al reiniciar el servidor empieza de cero.
const status = { running: false, lastSuccessAt: null, lastErrorAt: null, lastError: null, failures: 0 };

export const getMailStatus = () => ({
  configured: ENV.invoiceMail.configured,
  running: status.running,
  lastSuccessAt: status.lastSuccessAt,
  lastErrorAt: status.lastErrorAt,
  lastError: status.lastError,
});

const clip = (text, max) => (text ? String(text).replace(/\s+/g, " ").trim().slice(0, max) || null : null);
const dateValue = (text) => new Date(`${text}T00:00:00.000Z`);
const invoiceLabel = ({ invoiceNumber, supplier }) => [invoiceNumber ?? "sin número", supplier.name].filter(Boolean).join(" de ");

const UNREADABLE_FILE = new Set([XML_MESSAGES.unreadable, XML_MESSAGES.zipBroken]);

/** Un adjunto → sus facturas, o el motivo por el que no las da. Un archivo raro nunca detiene la corrida. */
const readFile = ({ name, buffer }) => {
  if (!buffer) return { result: MAIL_RESULTS.UNREADABLE, detail: XML_MESSAGES.tooLarge };
  try {
    return { invoices: readReceivedInvoices(buffer) };
  } catch (err) {
    if (err instanceof InvoiceFileError) {
      return { result: UNREADABLE_FILE.has(err.message) ? MAIL_RESULTS.UNREADABLE : MAIL_RESULTS.NOT_INVOICE, detail: err.message };
    }
    logger.error(`[facturas por correo] Adjunto ${name}: ${err.stack || err.message}`);
    return { result: MAIL_RESULTS.UNREADABLE, detail: XML_MESSAGES.unreadable };
  }
};

/** Por qué una factura no entra, o null si puede entrar. */
const rejection = (invoice, { companyNit, cutoff }) => {
  const label = invoiceLabel(invoice);
  if (!invoice.cufe || !invoice.printedDate) return { result: MAIL_RESULTS.UNREADABLE, detail: `${label}: no trae CUFE o fecha de emisión.` };
  if (!isCompanyNit(companyNit, invoice.buyerNit)) return { result: MAIL_RESULTS.OTHER_BUYER, detail: `${label}: a nombre del NIT ${invoice.buyerNit ?? "(sin NIT)"}.` };
  if (invoice.printedDate < cutoff) return { result: MAIL_RESULTS.BEFORE_CUTOFF, detail: `${label}: emitida el ${invoice.printedDate}.`, issueDate: invoice.printedDate };
  return null;
};

/**
 * Clasifica los adjuntos de un correo, sin BD: las facturas que pueden entrar y, de las demás, el motivo.
 * `skippedIssueDate` es la emisión más reciente entre las anteriores al corte: si el corte se adelanta, el
 * correo se vuelve a leer.
 */
export const classifyFiles = (files, rules) => {
  const candidates = new Map();
  const outcomes = [];
  for (const file of files) {
    const { invoices = [], ...failure } = readFile(file);
    if (failure.result) outcomes.push(failure);
    for (const invoice of invoices) {
      const rejected = rejection(invoice, rules);
      if (rejected) outcomes.push(rejected);
      else candidates.set(invoice.cufe, invoice);
    }
  }
  const skipped = outcomes.map((o) => o.issueDate).filter(Boolean).sort((a, b) => a.localeCompare(b));
  return { candidates: [...candidates.values()], outcomes, skippedIssueDate: skipped.at(-1) ?? null };
};

const createInvoice = async (tx, { imaId, invoice, ctx }) => {
  const data = {
    ima_id: imaId,
    rin_cufe: invoice.cufe,
    rin_supplier_nit: clip(invoice.supplier.nit, 20),
    rin_supplier_name: clip(invoice.supplier.name, 200),
    rin_invoice_number: invoice.invoiceNumber,
    rin_issue_date: dateValue(invoice.printedDate),
    rin_total: invoice.payableTotal,
    rin_line_count: invoice.rows.length,
    rin_state: STATES.PENDING,
  };
  const created = await tx.tbl_received_invoices.create({ data: { ...data, rin_xml: invoice.invoiceXml }, select: { rin_id: true } });
  await writeAudit(tx, {
    entity: AUDIT_ENTITIES.RECEIVED_INVOICE,
    recordId: created.rin_id,
    operation: AUDIT_OPERATIONS.CREATE,
    ctx,
    changes: Object.entries(data).map(([field, newValue]) => ({ field, oldValue: null, newValue })),
  });
};

/** Guarda el correo y sus facturas nuevas. Devuelve las que entraron. */
const storeMail = ({ uidValidity, uid, mail, classified }) =>
  withTransaction(async (tx) => {
    const { candidates, skippedIssueDate } = classified;
    const stored = candidates.length
      ? await tx.tbl_received_invoices.findMany({ where: { rin_cufe: { in: candidates.map((c) => c.cufe) } }, select: { rin_cufe: true } })
      : [];
    const known = new Set(stored.map((row) => row.rin_cufe));
    const outcomes = [
      ...candidates.map((c) => ({ result: known.has(c.cufe) ? MAIL_RESULTS.DUPLICATED : MAIL_RESULTS.RECEIVED, detail: invoiceLabel(c) })),
      ...classified.outcomes,
    ];
    const result = mainResult(outcomes.map((o) => o.result));
    const data = {
      ima_from: clip(mail.from, 200),
      ima_subject: clip(mail.subject, 200),
      ima_received_at: mail.receivedAt,
      ima_result: result,
      ima_detail: clip(outcomes.filter((o) => o.result === result).map((o) => o.detail).join(" · "), 300),
      ima_skipped_issue_date: skippedIssueDate ? dateValue(skippedIssueDate) : null,
    };
    const key = { ima_uid_validity: uidValidity, ima_uid: BigInt(uid) };
    const row = await tx.tbl_invoice_mails.upsert({ where: { ima_uid_validity_ima_uid: key }, create: { ...key, ...data }, update: data, select: { ima_id: true } });
    const fresh = candidates.filter((c) => !known.has(c.cufe));
    const ctx = anonymousContext(null);
    for (const invoice of fresh) await createInvoice(tx, { imaId: row.ima_id, invoice, ctx });
    return fresh;
  });

const notifyAll = async (type, title, body) => {
  const recipients = await findUsersWithPermission(RECIPIENT_PERMISSION);
  if (!recipients.length) return;
  publishNotifications(await withTransaction((tx) => createNotifications(tx, recipients.map((useId) => ({ useId, type, title, body, link: RECEIVED_LINK })))));
};

const notifyReceived = (invoices) => {
  const lines = invoices.slice(0, SUMMARY_LINES).map(invoiceLabel);
  if (invoices.length > SUMMARY_LINES) lines.push(`y ${invoices.length - SUMMARY_LINES} más.`);
  const title = invoices.length === 1 ? "Llegó 1 factura por verificar" : `Llegaron ${invoices.length} facturas por verificar`;
  return notifyAll(NOTIFICATION_TYPES.INVOICE_RECEIVED, title, lines.join("\n"));
};

const notifyFailure = async (reason, now) => {
  const recent = await prisma.tbl_notifications.findFirst({
    where: { ntf_type: NOTIFICATION_TYPES.INVOICE_MAIL_FAILED, ntf_create_at: { gte: new Date(now.getTime() - NOTIFY_EVERY_MS) } },
    select: { ntf_id: true },
  });
  if (!recent) await notifyAll(NOTIFICATION_TYPES.INVOICE_MAIL_FAILED, "No se puede leer el correo de facturas", `${reason} Las facturas nuevas no están llegando.`);
};

/** Correos pendientes: los que no se han leído y los que el corte dejó fuera y ahora entrarían. */
const pendingUids = async ({ uidValidity, uids, cutoff }) => {
  if (!uids.length) return [];
  const rows = await prisma.tbl_invoice_mails.findMany({
    where: { ima_uid_validity: uidValidity, OR: [{ ima_skipped_issue_date: null }, { ima_skipped_issue_date: { lt: dateValue(cutoff) } }] },
    select: { ima_uid: true },
  });
  const done = new Set(rows.map((row) => Number(row.ima_uid)));
  return uids.filter((uid) => !done.has(uid));
};

const checkMailbox = async () => {
  const [cutoff, companyNit] = await Promise.all([getSettingValue(SETTINGS.INVOICE_MAIL_CUTOFF_DATE.key), getSettingValue(SETTINGS.COMPANY_NIT.key)]);
  const received = [];
  const totals = { mails: 0, failed: 0, remaining: 0 };
  try {
    await withInvoiceMailbox(async ({ uidValidity, search, read, usable }) => {
      const pending = await pendingUids({ uidValidity, uids: await search(searchSince(cutoff)), cutoff });
      totals.remaining = Math.max(pending.length - MAX_MAILS_PER_RUN, 0);
      for (const uid of pending.slice(0, MAX_MAILS_PER_RUN)) {
        try {
          const mail = await read(uid);
          if (!mail) continue;
          received.push(...(await storeMail({ uidValidity, uid, mail, classified: classifyFiles(mail.files, { companyNit, cutoff }) })));
          totals.mails += 1;
        } catch (err) {
          // Un correo con problemas no detiene a los demás: queda sin leer y se intenta en la próxima corrida.
          if (!usable()) throw err;
          totals.failed += 1;
          logger.error(`[facturas por correo] Correo ${uid}: ${err.stack || err.message}`);
        }
      }
    });
  } finally {
    // También si la conexión se cortó a la mitad: lo que entró se avisa.
    if (received.length) await notifyReceived(received);
  }
  return { ...totals, received: received.length };
};

/**
 * Revisa el buzón una vez. 503 sin credencial o si el buzón no responde; 409 si ya hay una revisión.
 * @returns {Promise<{ mails: number, received: number, failed: number, remaining: number }>}
 */
export const checkInvoiceMail = async ({ now = new Date() } = {}) => {
  if (!ENV.invoiceMail.configured) throw httpError(503, MESSAGES.notConfigured);
  if (status.running) throw httpError(409, MESSAGES.running);
  status.running = true;
  try {
    const result = await checkMailbox();
    Object.assign(status, { lastSuccessAt: now, lastError: null, lastErrorAt: null, failures: 0 });
    return result;
  } catch (err) {
    const message = err.authenticationFailed ? MESSAGES.badCredentials : MESSAGES.mailFailed;
    Object.assign(status, { lastErrorAt: now, lastError: message, failures: status.failures + 1 });
    logger.error(`[facturas por correo] ${err.message}`);
    if (status.failures >= FAILURES_TO_NOTIFY) await notifyFailure(message, now);
    throw httpError(503, message);
  } finally {
    status.running = false;
  }
};

const checkedMessage = (received) => {
  if (!received) return "Correo revisado: no hay facturas nuevas.";
  return received === 1 ? "Correo revisado: llegó 1 factura." : `Correo revisado: llegaron ${received} facturas.`;
};

/** "Revisar correo ahora". */
export const checkMailNow = async () => {
  const result = await checkInvoiceMail();
  return { message: checkedMessage(result.received), ...result };
};

/** Job invoiceMail: sin credencial, o con otra revisión en curso, no hace nada. */
export const runInvoiceMailJob = async () => {
  if (!ENV.invoiceMail.configured) return { skipped: "sin configurar" };
  if (status.running) return { skipped: "ya en curso" };
  return checkInvoiceMail();
};
