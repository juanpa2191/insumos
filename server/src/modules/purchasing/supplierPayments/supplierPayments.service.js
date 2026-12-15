// Pagos a proveedores (docs/specs/SPEC_PAGOS_PROVEEDORES.md): registrar un pago repartido entre facturas del
// mismo proveedor, anularlo con motivo, listarlo y exportarlo. Las reglas puras están en
// supplierPaymentsTerms.js; los soportes, en paymentAttachments.service.js.
//
// Orden de bloqueo (ADR-0004): registrar bloquea sus COMPRAs, que es donde vive el saldo; anular, el
// PAGO_PROVEEDOR. Anular solo libera saldo: no necesita las compras.
import { prisma } from "../../../common/configs/prismaClient.js";
import { ACTIVE_STATUS, DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { REASON_SCOPES, reasonsOfScope, transitionReasonById } from "../../../common/constants/transitionReasons.constants.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { findExportRows, formatMoneyText, renderExport } from "../../../common/services/export.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { moneyText } from "../../../common/utils/money.utils.js";
import { containsFilter, dateRangeFilter, filtersWhere, idFilter, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { dateText, purchaseNumber, STATES as PURCHASE_STATES, todayText, toDateValue } from "../purchases/purchasesTerms.js";
import { paidByPurchase } from "./purchasePayments.js";
import {
  allocationTotal,
  assertTransition,
  assertWithinBalance,
  MESSAGES,
  METHOD_NAMES,
  parsePaymentNumber,
  paymentNumber,
  resolveAllocation,
  STATE_ALLOWS,
  STATE_NAMES,
  STATES,
} from "./supplierPaymentsTerms.js";

const PAYMENT_SORT_FIELDS = Object.freeze({
  number: (dir) => [{ spm_id: dir }],
  date: (dir) => [{ spm_date: dir }, { spm_id: dir }],
  supplier: (dir) => [{ tbl_suppliers: { sup_business_name: dir } }, { spm_id: "desc" }],
  amount: (dir) => [{ spm_amount: dir }, { spm_id: "desc" }],
});

const LIVE_ATTACHMENTS = Object.freeze({ sta_id: ACTIVE_STATUS });

// Nunca spf_data: los bytes solo los lee paymentAttachments.service.js (DEC-046).
const PAYMENT_SELECT = Object.freeze({
  spm_id: true,
  sup_id: true,
  spm_date: true,
  spm_amount: true,
  spm_method: true,
  spm_reference: true,
  spm_notes: true,
  spm_state: true,
  spm_create_at: true,
  tbl_suppliers: { select: { sup_business_name: true } },
  created_by_user: USER_NAME_SELECT,
  tbl_supplier_payment_invoices: {
    orderBy: { pur_id: "asc" },
    select: { pur_id: true, spi_amount: true, tbl_purchases: { select: { pur_invoice_number: true } } },
  },
  tbl_supplier_payment_attachments: {
    where: LIVE_ATTACHMENTS,
    orderBy: { spf_id: "asc" },
    select: { spf_id: true, spf_name: true, spf_mime: true, spf_size: true, spf_create_at: true, created_by_user: USER_NAME_SELECT },
  },
  tbl_supplier_payment_status_history: {
    orderBy: { sph_id: "asc" },
    select: { trr_id: true, sph_observation: true, sph_create_at: true, tbl_users: USER_NAME_SELECT },
  },
});

const attachmentDto = (row) => ({
  spfId: row.spf_id,
  name: row.spf_name,
  mime: row.spf_mime,
  size: row.spf_size,
  createdAt: row.spf_create_at,
  createdByName: userFullName(row.created_by_user),
});

const cancellationDto = (row) =>
  row
    ? {
        reasonName: transitionReasonById(row.trr_id)?.name ?? null,
        observation: row.sph_observation,
        createdAt: row.sph_create_at,
        createdByName: userFullName(row.tbl_users),
      }
    : null;

const toDto = (row) => ({
  spmId: row.spm_id,
  number: paymentNumber(row.spm_id),
  supId: row.sup_id,
  supplierName: row.tbl_suppliers.sup_business_name,
  date: dateText(row.spm_date),
  amount: moneyText(row.spm_amount),
  method: row.spm_method,
  methodName: METHOD_NAMES[row.spm_method],
  reference: row.spm_reference,
  notes: row.spm_notes,
  state: row.spm_state,
  stateName: STATE_NAMES[row.spm_state],
  allowedActions: [...STATE_ALLOWS[row.spm_state]],
  invoices: row.tbl_supplier_payment_invoices.map((item) => ({
    purId: item.pur_id,
    number: purchaseNumber(item.pur_id),
    invoiceNumber: item.tbl_purchases.pur_invoice_number,
    amount: moneyText(item.spi_amount),
  })),
  attachments: row.tbl_supplier_payment_attachments.map(attachmentDto),
  cancellation: cancellationDto(row.tbl_supplier_payment_status_history[0]),
  createdAt: row.spm_create_at,
  createdByName: userFullName(row.created_by_user),
});

// — Consultas —

/** `support`: "WITH" o "WITHOUT" (con soporte o sin él). */
const supportFilter = (support) => {
  if (!support) return null;
  return { tbl_supplier_payment_attachments: support === "WITH" ? { some: LIVE_ATTACHMENTS } : { none: LIVE_ATTACHMENTS } };
};

const paymentListQuery = ({ number, reference, invoiceNumber, supId, method, support, dateFrom, dateTo, state, sortField, sortOrder }) => {
  const where = filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
    number ? { spm_id: parsePaymentNumber(number) ?? 0 } : null,
    containsFilter("spm_reference", reference),
    invoiceNumber ? { tbl_supplier_payment_invoices: { some: { tbl_purchases: { pur_invoice_number: { contains: invoiceNumber } } } } } : null,
    idFilter("sup_id", supId),
    method ? { spm_method: method } : null,
    supportFilter(support),
    dateRangeFilter("spm_date", dateFrom, dateTo),
  ]);
  return {
    where,
    whereWithState: state ? { AND: [where, { spm_state: state }] } : where,
    orderBy: resolveOrderBy(PAYMENT_SORT_FIELDS, sortField, sortOrder ?? -1, "number"),
  };
};

export const paginationSupplierPayments = async ({ first, rows, page, limit, ...filters }) => {
  const { where, whereWithState, orderBy } = paymentListQuery(filters);
  const [list, groups] = await Promise.all([
    paginate(prisma.tbl_supplier_payments, { where: whereWithState, select: PAYMENT_SELECT, orderBy }, { first, rows, page, limit }),
    prisma.tbl_supplier_payments.groupBy({ by: ["spm_state"], where, _count: { _all: true } }),
  ]);
  return { ...list, results: list.results.map(toDto), stateCounts: Object.fromEntries(groups.map((group) => [group.spm_state, group._count._all])) };
};

export const getSupplierPayment = async ({ spmId }) => {
  const row = await prisma.tbl_supplier_payments.findFirst({ where: { spm_id: spmId, sta_id: { not: DELETED_STATUS } }, select: PAYMENT_SELECT });
  if (!row) throw notFound(MESSAGES.notFound);
  return toDto(row);
};

/** Pagos de una factura, el más reciente primero; cada uno con lo que le tocó a ella. */
export const getInvoicePayments = async ({ purId }) => {
  const rows = await prisma.tbl_supplier_payments.findMany({
    where: { sta_id: { not: DELETED_STATUS }, tbl_supplier_payment_invoices: { some: { pur_id: purId } } },
    select: PAYMENT_SELECT,
    orderBy: [{ spm_date: "desc" }, { spm_id: "desc" }],
  });
  return rows.map(toDto).map((payment) => ({ ...payment, invoiceAmount: payment.invoices.find((item) => item.purId === purId).amount }));
};

export const getCancelReasons = () =>
  reasonsOfScope(REASON_SCOPES.SUPPLIER_PAYMENT_CANCEL).map((r) => ({ trrId: r.id, name: r.name, requiresObservation: r.requiresObservation }));

export const calculateSupplierPayment = ({ invoices }) => ({ total: allocationTotal(invoices) });

// — Reporte (DEC-027) —

const EXPORT_COLUMNS = Object.freeze([
  { header: "Pago", key: "number", width: 12 },
  { header: "Estado", key: "stateName", width: 12 },
  { header: "Fecha", key: "date", width: 12 },
  { header: "Proveedor", key: "supplierName", width: 30, wrap: true },
  { header: "Medio", key: "methodName", width: 14 },
  { header: "Comprobante", key: "reference", width: 18, wrap: true },
  { header: "Valor", key: "amount", width: 16, type: "money" },
  { header: "Soportes", key: "attachmentCount", width: 10, type: "number" },
  { header: "Observaciones", key: "notes", width: 28, wrap: true },
]);

const EXPORT_DETAIL_COLUMNS = Object.freeze([
  { header: "Pago", key: "number", width: 12 },
  { header: "Estado", key: "stateName", width: 12 },
  { header: "Fecha", key: "date", width: 12 },
  { header: "Proveedor", key: "supplierName", width: 30, wrap: true },
  { header: "Compra", key: "purchase", width: 12 },
  { header: "Factura", key: "invoiceNumber", width: 18 },
  { header: "Valor aplicado", key: "invoiceAmount", width: 16, type: "money" },
]);

const SUPPORT_NAMES = Object.freeze({ WITH: "Con soporte", WITHOUT: "Sin soporte" });

const describeFilters = async ({ number, reference, invoiceNumber, supId, method, support, dateFrom, dateTo, state }) => {
  const supplier = supId ? await prisma.tbl_suppliers.findUnique({ where: { sup_id: supId }, select: { sup_business_name: true } }) : null;
  const entries = [
    ["Pago", number],
    ["Comprobante", reference],
    ["Factura", invoiceNumber],
    ["Proveedor", supplier?.sup_business_name],
    ["Medio", METHOD_NAMES[method]],
    ["Soporte", SUPPORT_NAMES[support]],
    ["Desde", dateFrom],
    ["Hasta", dateTo],
    ["Estado", STATE_NAMES[state]],
  ];
  return entries.filter(([, value]) => value).map(([label, value]) => ({ label, value: String(value) }));
};

export const exportSupplierPayments = async ({ format, first, rows, page, limit, ...filters }) => {
  const { whereWithState, orderBy } = paymentListQuery(filters);
  const found = await findExportRows(prisma.tbl_supplier_payments, { where: whereWithState, select: PAYMENT_SELECT, orderBy });
  const payments = found.map(toDto).map((payment) => ({ ...payment, attachmentCount: payment.attachments.length }));
  const details = {
    title: "Facturas pagadas",
    columns: EXPORT_DETAIL_COLUMNS,
    rows: payments.flatMap((payment) => payment.invoices.map((item) => ({ ...payment, purchase: item.number, invoiceNumber: item.invoiceNumber, invoiceAmount: item.amount }))),
  };
  return renderExport({ format, title: "Pagos a proveedores", columns: EXPORT_COLUMNS, rows: payments, filters: await describeFilters(filters), details });
};

// — Registrar —

const idempotencyTarget = {
  model: "tbl_supplier_payments",
  keyField: "spm_idempotency_key",
  hashField: "spm_idempotency_hash",
  ownerField: "spm_create_by",
  replay: (row) => ({ message: MESSAGES.created, spmId: row.spm_id, number: paymentNumber(row.spm_id) }),
};

const PURCHASE_SELECT = Object.freeze({ pur_id: true, sup_id: true, pur_state: true, sta_id: true, pur_total: true, pur_invoice_number: true });

/** Las compras del pago, bajo bloqueo: vivas, no anuladas y del proveedor elegido. */
const loadPurchases = async (tx, purIds, supId) => {
  const rows = await tx.tbl_purchases.findMany({ where: { pur_id: { in: purIds } }, select: PURCHASE_SELECT });
  const usable = rows.filter((row) => row.sta_id !== DELETED_STATUS && row.pur_state !== PURCHASE_STATES.CANCELLED);
  if (usable.length !== purIds.length) throw httpError(400, MESSAGES.invoiceUnavailable);
  if (usable.some((row) => row.sup_id !== supId)) throw httpError(400, MESSAGES.otherSupplier);
  return new Map(usable.map((row) => [row.pur_id, row]));
};

const invoicesText = (rows, purchasesById) =>
  rows.map((row) => `${purchaseNumber(row.pur_id)} (${purchasesById.get(row.pur_id).pur_invoice_number}): $${formatMoneyText(moneyText(row.spi_amount))}`).join("; ");

export const saveSupplierPayment = async ({ input, ctx, idempotencyKey }) => {
  if (input.date > todayText()) throw httpError(400, MESSAGES.futureDate);
  const { rows, total } = resolveAllocation(input.invoices);
  const purIds = rows.map((row) => row.pur_id);
  return runIdempotent({
    target: idempotencyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: input,
    execute: (idempotencyData) =>
      withLockedTransaction({ COMPRA: purIds }, async (tx) => {
        const purchasesById = await loadPurchases(tx, purIds, input.supId);
        assertWithinBalance({ rows, purchasesById, paidById: await paidByPurchase(tx, purIds) });
        const reference = input.reference || null;
        const created = await tx.tbl_supplier_payments.create({
          data: {
            sup_id: input.supId,
            spm_date: toDateValue(input.date),
            spm_amount: total,
            spm_method: input.method,
            spm_reference: reference,
            spm_notes: input.notes || null,
            spm_state: STATES.REGISTERED,
            sta_id: ACTIVE_STATUS,
            spm_create_by: ctx.useId,
            spm_update_by: ctx.useId,
            ...idempotencyData,
          },
          select: { spm_id: true },
        });
        await tx.tbl_supplier_payment_invoices.createMany({ data: rows.map((row) => ({ ...row, spm_id: created.spm_id })) });
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.SUPPLIER_PAYMENT,
          recordId: created.spm_id,
          operation: AUDIT_OPERATIONS.CREATE,
          ctx,
          changes: [
            { field: "sup_id", oldValue: null, newValue: input.supId },
            { field: "spm_date", oldValue: null, newValue: input.date },
            { field: "spm_amount", oldValue: null, newValue: moneyText(total) },
            { field: "spm_method", oldValue: null, newValue: input.method },
            { field: "spm_reference", oldValue: null, newValue: reference },
            { field: "invoices", oldValue: null, newValue: invoicesText(rows, purchasesById) },
          ],
        });
        return { message: MESSAGES.created, spmId: created.spm_id, number: paymentNumber(created.spm_id) };
      }),
  });
};

// — Anular —

const historyTarget = {
  model: "tbl_supplier_payment_status_history",
  keyField: "sph_idempotency_key",
  hashField: "sph_idempotency_hash",
  ownerField: "sph_create_by",
  replay: (row) => ({ message: MESSAGES.cancelled, spmId: row.spm_id, state: row.sph_to_state }),
};

export const cancelSupplierPayment = async ({ spmId, trrId, observation, ctx, idempotencyKey }) => {
  const reason = transitionReasonById(trrId);
  if (!reason || reason.scope !== REASON_SCOPES.SUPPLIER_PAYMENT_CANCEL) throw httpError(400, MESSAGES.reasonRequired);
  if (reason.requiresObservation && !observation) throw httpError(400, MESSAGES.observationRequired);
  return runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { spmId, action: "cancel", trrId, observation: observation || null },
    execute: (idempotencyData) =>
      withLockedTransaction({ PAGO_PROVEEDOR: spmId }, async (tx) => {
        const before = await tx.tbl_supplier_payments.findUnique({ where: { spm_id: spmId }, select: { spm_state: true, spm_amount: true, sta_id: true } });
        if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
        const rule = assertTransition("cancel", before.spm_state);
        await tx.tbl_supplier_payments.update({ where: { spm_id: spmId }, data: { spm_state: rule.to, spm_update_by: ctx.useId } });
        await tx.tbl_supplier_payment_status_history.create({
          data: {
            spm_id: spmId,
            sph_action: "cancel",
            sph_from_state: before.spm_state,
            sph_to_state: rule.to,
            trr_id: reason.id,
            sph_observation: observation || null,
            sph_create_by: ctx.useId,
            ...idempotencyData,
          },
        });
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.SUPPLIER_PAYMENT,
          recordId: spmId,
          operation: AUDIT_OPERATIONS.CANCEL,
          ctx,
          changes: [
            { field: "spm_state", oldValue: before.spm_state, newValue: rule.to },
            { field: "spm_amount", oldValue: moneyText(before.spm_amount), newValue: null },
            { field: "reason", oldValue: null, newValue: observation ? `${reason.name}: ${observation}` : reason.name },
          ],
        });
        return { message: MESSAGES.cancelled, spmId, state: rule.to };
      }),
  });
};
