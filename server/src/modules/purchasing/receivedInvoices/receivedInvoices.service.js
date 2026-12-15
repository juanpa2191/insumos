// Bandeja de facturas que llegaron por correo (docs/specs/SPEC_FACTURAS_CORREO.md). Registrar una factura es
// guardar su compra (purchases.service, con invoiceRegistration.js); aquí se consultan, se descartan y se
// reabren. El proveedor se reconoce por su NIT al mostrar: crearlo basta para que la factura lo tome.
//
// Orden de bloqueo (ADR-0004): FACTURA_RECIBIDA → COMPRA.
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { REASON_SCOPES, reasonsOfScope, transitionReasonById } from "../../../common/constants/transitionReasons.constants.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { moneyText } from "../../../common/utils/money.utils.js";
import { containsFilter, dateRangeFilter, filtersWhere, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { activeSuppliers, readInvoiceFile, supplierByNit } from "../purchases/invoiceReader/invoiceReading.service.js";
import { dateText, purchaseNumber, STATE_NAMES as PURCHASE_STATE_NAMES, STATES as PURCHASE_STATES } from "../purchases/purchasesTerms.js";
import { assertTransition, historyRow, MAIL_RESULT_NAMES, MESSAGES, purchaseAlive, STATE_ALLOWS, STATE_NAMES, STATES } from "./receivedInvoicesTerms.js";

export const RECEIVED_INVOICE_SORT_FIELDS = Object.freeze({
  issueDate: (dir) => [{ rin_issue_date: dir }, { rin_id: dir }],
  supplier: (dir) => [{ rin_supplier_name: dir }, { rin_id: "desc" }],
  total: (dir) => [{ rin_total: dir }, { rin_id: "desc" }],
});

const PURCHASE_SELECT = Object.freeze({ select: { pur_id: true, pur_state: true, sta_id: true } });

// Sin rin_xml: pesa, y solo lo necesita la propuesta.
const LIST_SELECT = Object.freeze({
  rin_id: true,
  rin_supplier_nit: true,
  rin_supplier_name: true,
  rin_invoice_number: true,
  rin_issue_date: true,
  rin_total: true,
  rin_line_count: true,
  rin_state: true,
  rin_create_at: true,
  rin_update_at: true,
  tbl_purchases: PURCHASE_SELECT,
  updated_by_user: USER_NAME_SELECT,
});

/** La compra de la factura ya no cuenta: se eliminó el borrador o se anuló. */
const isPurchaseGone = (purchase) => !purchase || purchase.sta_id === DELETED_STATUS || purchase.pur_state === PURCHASE_STATES.CANCELLED;

const purchaseDto = (purchase) => {
  if (!purchase) return null;
  const stateName = purchase.sta_id === DELETED_STATUS ? "Eliminada" : PURCHASE_STATE_NAMES[purchase.pur_state];
  return { purId: purchase.pur_id, number: purchaseNumber(purchase.pur_id), stateName };
};

const actionsOf = (row) => (row.rin_state === STATES.REGISTERED && !isPurchaseGone(row.tbl_purchases) ? [] : [...STATE_ALLOWS[row.rin_state]]);

/** Por nombre o por NIT, con o sin puntos. */
const supplierFilter = (text) => {
  const value = typeof text === "string" ? text.trim() : "";
  if (!value) return null;
  const digits = value.replace(/[.\s-]/g, "");
  return { OR: [{ rin_supplier_name: { contains: value } }, ...(/^\d+$/.test(digits) ? [{ rin_supplier_nit: { contains: digits } }] : [])] };
};

const whereOf = (params) =>
  filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
    containsFilter("rin_invoice_number", params.invoiceNumber),
    supplierFilter(params.supplier),
    dateRangeFilter("rin_issue_date", params.dateFrom, params.dateTo),
  ]);

const countStates = async (where) => {
  const groups = await prisma.tbl_received_invoices.groupBy({ by: ["rin_state"], where, _count: { _all: true } });
  return Object.fromEntries(groups.map((group) => [group.rin_state, group._count._all]));
};

/** Compras vivas con el mismo proveedor y número: la factura ya se registró a mano. */
const registeredByHand = async (pairs) => {
  if (!pairs.length) return new Map();
  const rows = await prisma.tbl_purchases.findMany({
    where: {
      sta_id: { not: DELETED_STATUS },
      pur_state: { not: PURCHASE_STATES.CANCELLED },
      OR: pairs.map(({ supId, number }) => ({ sup_id: supId, pur_invoice_number: number })),
    },
    select: { pur_id: true, sup_id: true, pur_invoice_number: true },
  });
  return new Map(rows.map((row) => [`${row.sup_id}|${row.pur_invoice_number}`, purchaseNumber(row.pur_id)]));
};

const toDto = (row, supplier, existingPurchase) => ({
  rinId: row.rin_id,
  supplierName: supplier?.name ?? row.rin_supplier_name,
  supplierNit: row.rin_supplier_nit,
  supplierRegistered: Boolean(supplier),
  invoiceNumber: row.rin_invoice_number,
  issueDate: dateText(row.rin_issue_date),
  total: moneyText(row.rin_total),
  lineCount: row.rin_line_count,
  state: row.rin_state,
  stateName: STATE_NAMES[row.rin_state],
  purchase: purchaseDto(row.tbl_purchases),
  existingPurchase,
  allowedActions: actionsOf(row),
  receivedAt: row.rin_create_at,
  updatedAt: row.rin_update_at,
  updatedByName: userFullName(row.updated_by_user),
});

export const paginationReceivedInvoices = async (params) => {
  const where = whereOf(params);
  const orderBy = resolveOrderBy(RECEIVED_INVOICE_SORT_FIELDS, params.sortField, params.sortOrder, "issueDate");
  const [list, stateCounts, suppliers] = await Promise.all([
    paginate(prisma.tbl_received_invoices, { where: params.state ? { AND: [where, { rin_state: params.state }] } : where, select: LIST_SELECT, orderBy }, params),
    countStates(where),
    activeSuppliers(),
  ]);
  const rows = list.results.map((row) => ({ row, supplier: supplierByNit(suppliers, row.rin_supplier_nit) }));
  const byHand = await registeredByHand(
    rows
      .filter(({ row, supplier }) => row.rin_state === STATES.PENDING && supplier && row.rin_invoice_number)
      .map(({ row, supplier }) => ({ supId: supplier.supId, number: row.rin_invoice_number }))
  );
  return { ...list, stateCounts, results: rows.map(({ row, supplier }) => toDto(row, supplier, byHand.get(`${supplier?.supId}|${row.rin_invoice_number}`) ?? null)) };
};

/** Propuesta de compra desde el XML guardado: la misma de "Cargar factura (XML)", con lo aprendido hasta hoy. */
export const getReceivedInvoiceProposal = async ({ rinId }) => {
  const row = await prisma.tbl_received_invoices.findFirst({ where: { rin_id: rinId, sta_id: { not: DELETED_STATUS } }, select: { rin_state: true, rin_xml: true } });
  if (!row) throw notFound(MESSAGES.notFound);
  assertTransition("register", row.rin_state);
  return { rinId, ...(await readInvoiceFile({ buffer: Buffer.from(row.rin_xml, "utf8") })) };
};

export const getDiscardReasons = () =>
  reasonsOfScope(REASON_SCOPES.INVOICE_DISCARD).map((r) => ({ trrId: r.id, name: r.name, requiresObservation: r.requiresObservation }));

/** Registro de correos leídos, el más reciente primero. */
export const paginationInvoiceMails = async (params) => {
  const list = await paginate(
    prisma.tbl_invoice_mails,
    {
      where: params.result ? { ima_result: params.result } : {},
      select: { ima_id: true, ima_from: true, ima_subject: true, ima_received_at: true, ima_result: true, ima_detail: true },
      orderBy: [{ ima_received_at: "desc" }, { ima_id: "desc" }],
    },
    params
  );
  return {
    ...list,
    results: list.results.map((row) => ({
      imaId: row.ima_id,
      from: row.ima_from,
      subject: row.ima_subject,
      receivedAt: row.ima_received_at,
      result: row.ima_result,
      resultName: MAIL_RESULT_NAMES[row.ima_result],
      detail: row.ima_detail,
    })),
  };
};

// — Transiciones —

const TRANSITION_MESSAGES = Object.freeze({ discard: MESSAGES.discarded, reopen: MESSAGES.reopened });

const historyTarget = {
  model: "tbl_received_invoice_status_history",
  keyField: "rsh_idempotency_key",
  hashField: "rsh_idempotency_hash",
  ownerField: "rsh_create_by",
  replay: (row) => ({ message: TRANSITION_MESSAGES[row.rsh_action], rinId: row.rin_id, state: row.rsh_to_state }),
};

/** Aplica la transición bajo bloqueo: estado, historial y bitácora. `guard` revisa lo propio de cada acción. */
const applyTransition = async (tx, { rinId, action, operation, trrId = null, observation = null, ctx, idempotencyData, guard }) => {
  const row = await tx.tbl_received_invoices.findUnique({
    where: { rin_id: rinId },
    select: { rin_state: true, pur_id: true, sta_id: true, tbl_purchases: PURCHASE_SELECT },
  });
  if (!row || row.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
  const rule = assertTransition(action, row.rin_state);
  guard?.(row);
  await tx.tbl_received_invoices.update({ where: { rin_id: rinId }, data: { rin_state: rule.to, pur_id: null, rin_update_by: ctx.useId } });
  await tx.tbl_received_invoice_status_history.create({ data: { ...historyRow({ rinId, action, from: row.rin_state, ctx, trrId, observation }), ...idempotencyData } });
  const changes = [{ field: "rin_state", oldValue: row.rin_state, newValue: rule.to }];
  if (row.pur_id) changes.push({ field: "pur_id", oldValue: row.pur_id, newValue: null });
  if (trrId) changes.push({ field: "trr_id", oldValue: null, newValue: transitionReasonById(trrId).name });
  if (observation) changes.push({ field: "rsh_observation", oldValue: null, newValue: observation });
  await writeAudit(tx, { entity: AUDIT_ENTITIES.RECEIVED_INVOICE, recordId: rinId, operation, ctx, changes });
  return { message: TRANSITION_MESSAGES[action], rinId, state: rule.to };
};

export const discardReceivedInvoice = async ({ rinId, trrId, observation, ctx, idempotencyKey }) => {
  const reason = transitionReasonById(trrId);
  if (!reason || reason.scope !== REASON_SCOPES.INVOICE_DISCARD) throw httpError(400, MESSAGES.reasonRequired);
  if (reason.requiresObservation && !observation) throw httpError(400, MESSAGES.observationRequired);
  return runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { rinId, action: "discard", trrId, observation },
    execute: (idempotencyData) =>
      withLockedTransaction({ FACTURA_RECIBIDA: rinId }, (tx) =>
        applyTransition(tx, { rinId, action: "discard", operation: AUDIT_OPERATIONS.DISCARD, trrId, observation, ctx, idempotencyData })
      ),
  });
};

/** Reabrir: de descartada, o de registrada si su compra se eliminó o se anuló. */
export const reopenReceivedInvoice = ({ rinId, observation, ctx, idempotencyKey }) =>
  runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { rinId, action: "reopen", observation },
    execute: async (idempotencyData) => {
      // La compra se bloquea también: su estado decide si la factura se puede reabrir.
      const target = await prisma.tbl_received_invoices.findUnique({ where: { rin_id: rinId }, select: { pur_id: true } });
      if (!target) throw notFound(MESSAGES.notFound);
      const guard = (row) => {
        if (row.pur_id !== target.pur_id) throw httpError(409, MESSAGES.changedWhileLocking);
        if (row.pur_id && !isPurchaseGone(row.tbl_purchases)) throw httpError(409, purchaseAlive(purchaseNumber(row.pur_id)));
      };
      return withLockedTransaction({ FACTURA_RECIBIDA: rinId, ...(target.pur_id ? { COMPRA: target.pur_id } : {}) }, (tx) =>
        applyTransition(tx, { rinId, action: "reopen", operation: AUDIT_OPERATIONS.REOPEN, observation, ctx, idempotencyData, guard })
      );
    },
  });
