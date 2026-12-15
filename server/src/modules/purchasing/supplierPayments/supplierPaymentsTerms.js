// Reglas puras de los pagos a proveedores (docs/specs/SPEC_PAGOS_PROVEEDORES.md): estados, medios, estado de
// pago de una factura y reparto del pago. Sin Prisma: las prueba supplierPaymentsTerms.test.js sin mocks.
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { formatMoneyText } from "../../../common/services/export.service.js";
import { httpError } from "../../../common/utils/httpError.utils.js";
import { moneyText, sumMoney, toMoney } from "../../../common/utils/money.utils.js";

const P = PERMISSIONS.purchasing.supplierPayments;

export const STATES = Object.freeze({ REGISTERED: "REGISTERED", CANCELLED: "CANCELLED" });
export const STATE_NAMES = Object.freeze({ REGISTERED: "Registrado", CANCELLED: "Anulado" });

export const TRANSITIONS = Object.freeze({
  cancel: Object.freeze({ from: [STATES.REGISTERED], to: STATES.CANCELLED, permission: P.cancel, requiresReason: true }),
});

/** Qué escrituras admite cada estado: un pago no se edita, se anula; sus soportes, mientras esté registrado. */
export const STATE_ALLOWS = Object.freeze({
  [STATES.REGISTERED]: Object.freeze(["cancel", "attach"]),
  [STATES.CANCELLED]: Object.freeze([]),
});

export const METHODS = Object.freeze({ CASH: "CASH", DEPOSIT: "DEPOSIT", TRANSFER: "TRANSFER" });
export const METHOD_NAMES = Object.freeze({ CASH: "Efectivo", DEPOSIT: "Consignación", TRANSFER: "Transferencia" });

/** Estado de pago de una factura: se calcula, no se guarda. */
export const PAYMENT_STATES = Object.freeze({ PENDING: "PENDING", PARTIAL: "PARTIAL", PAID: "PAID" });
export const PAYMENT_STATE_NAMES = Object.freeze({ PENDING: "Pendiente", PARTIAL: "Abonada", PAID: "Pagada" });

export const MAX_INVOICES = 100;
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const MESSAGES = Object.freeze({
  notFound: "No se encontró el pago.",
  invoiceNotFound: "No se encontró la factura.",
  attachmentNotFound: "No se encontró el soporte.",
  created: "Pago registrado.",
  cancelled: "Pago anulado: sus facturas recuperaron el saldo.",
  attached: "Soporte agregado.",
  detached: "Soporte quitado.",
  futureDate: "La fecha del pago no puede ser futura.",
  noInvoices: "Elige al menos una factura para el pago.",
  repeatedInvoice: "Una factura está dos veces en el pago.",
  zeroAmount: "El valor de cada factura debe ser mayor que 0.",
  invoiceUnavailable: "Una de las facturas ya no está disponible. Vuelve a elegir el proveedor.",
  otherSupplier: "Todas las facturas del pago deben ser del mismo proveedor.",
  reasonRequired: "Elige el motivo de la anulación.",
  observationRequired: "Explica el motivo de la anulación.",
  attachmentInvalid: "El soporte debe ser una foto (JPG o PNG) o un PDF.",
  attachmentTooLarge: "El soporte debe pesar máximo 5 MB.",
  tooManyAttachments: `Un pago admite hasta ${MAX_ATTACHMENTS} soportes.`,
});

const badRequest = (message) => httpError(400, message);

/** Número visible del pago: PP-000123. */
export const paymentNumber = (spmId) => `PP-${String(spmId).padStart(6, "0")}`;

/** "PP-000123", "pp-123" o "123" → 123; null si no es un número de pago. */
export const parsePaymentNumber = (text) => {
  const match = /^\s*(?:PP-?)?0*(\d{1,9})\s*$/i.exec(String(text ?? ""));
  return match ? Number.parseInt(match[1], 10) : null;
};

/** Regla de la transición, o 409 con el nombre del estado actual. */
export const assertTransition = (name, current) => {
  const rule = TRANSITIONS[name];
  if (rule?.from.includes(current)) return rule;
  throw httpError(409, `El pago ya está ${STATE_NAMES[current]?.toLowerCase() ?? current}.`);
};

/** Los soportes solo cambian con el pago registrado. */
export const assertCanAttach = (current) => {
  if (!STATE_ALLOWS[current]?.includes("attach")) throw httpError(409, "El pago está anulado: sus soportes no cambian.");
};

/** Saldo y estado de pago de una factura desde su total y lo pagado. */
export const invoiceBalance = (total, paid) => {
  const paidAmount = toMoney(paid ?? 0);
  const balance = toMoney(total).minus(paidAmount);
  let state = PAYMENT_STATES.PAID;
  if (balance.greaterThan(0)) state = paidAmount.greaterThan(0) ? PAYMENT_STATES.PARTIAL : PAYMENT_STATES.PENDING;
  return { paid: moneyText(paidAmount), balance: moneyText(balance), paymentState: state, paymentStateName: PAYMENT_STATE_NAMES[state] };
};

/** Total del reparto mientras se digita (vista previa): lo vacío cuenta como 0. */
export const allocationTotal = (invoices) => moneyText(sumMoney((invoices ?? []).map((invoice) => invoice.amount || "0")));

/** Forma del reparto: al menos una factura, sin repetir y con valor. Devuelve las filas y su total. */
export const resolveAllocation = (invoices) => {
  if (!invoices?.length) throw badRequest(MESSAGES.noInvoices);
  if (new Set(invoices.map((invoice) => invoice.purId)).size !== invoices.length) throw badRequest(MESSAGES.repeatedInvoice);
  const rows = invoices.map((invoice) => ({ pur_id: invoice.purId, spi_amount: toMoney(invoice.amount) }));
  if (rows.some((row) => !row.spi_amount.greaterThan(0))) throw badRequest(MESSAGES.zeroAmount);
  return { rows, total: toMoney(sumMoney(rows.map((row) => row.spi_amount))) };
};

/** Ningún valor supera el saldo de su factura (INV-G1). Se llama con las compras bloqueadas. */
export const assertWithinBalance = ({ rows, purchasesById, paidById }) => {
  for (const row of rows) {
    const purchase = purchasesById.get(row.pur_id);
    const { balance } = invoiceBalance(purchase.pur_total, paidById.get(row.pur_id));
    if (row.spi_amount.greaterThan(toMoney(balance))) {
      throw badRequest(`El pago supera el saldo de la factura ${purchase.pur_invoice_number}: debe $${formatMoneyText(balance)}.`);
    }
  }
};

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const startsWith = (buffer, bytes) => buffer.length >= bytes.length && bytes.every((byte, i) => buffer[i] === byte);

/** Qué es el archivo según su firma (DEC-046): "image", "pdf" o null. */
export const attachmentKind = (buffer) => {
  if (startsWith(buffer, PDF)) return "pdf";
  if (startsWith(buffer, PNG) || startsWith(buffer, JPEG)) return "image";
  return null;
};

/** Nombre limpio del soporte, con la extensión de lo que se guardó. */
export const attachmentName = (name, kind) => {
  const base = String(name ?? "")
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .replace(/[^\p{L}\p{N} ._()-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  return `${base || "soporte"}.${kind === "pdf" ? "pdf" : "jpg"}`;
};
