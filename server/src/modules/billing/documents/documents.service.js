// Documentos de cobro (docs/specs/SPEC_COBRO.md): la cuenta de cobro (etapa 1, DESGLOSE_COBRO_ETAPA1) y las
// notas crédito y débito (etapa 2, DESGLOSE_COBRO_ETAPA2). Workflows: cuenta (venta despachada) → ISSUED →
// CANCELLED; nota DRAFT → ISSUED → CANCELLED. Las reglas puras están en documentsTerms.js; el PDF, en
// chargeAccountPdf.js.
//
// Orden de bloqueo (ADR-0004): emitir la cuenta bloquea VENTA → PARAMETRO (el primer número del tipo), que
// serializa las emisiones y con ellas el consecutivo (INV-B2); anular bloquea DOCUMENTO_COBRO. Toda
// operación de una nota bloquea DOCUMENTO_COBRO (la cuenta y la nota: serializa el tope y lo devuelto);
// emitirla o anularla con devolución, además PRODUCTO → LOTE; emitirla, el PARAMETRO de su tipo.
import { prisma } from "../../../common/configs/prismaClient.js";
import { ENV } from "../../../common/configs/env.config.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { ISSUER_SETTING_KEYS, parseSettingValue, SETTINGS, settingByKey } from "../../../common/constants/settings.constants.js";
import { reasonsOfScope, transitionReasonById } from "../../../common/constants/transitionReasons.constants.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { dispatchEmail, EMAIL_KINDS, enqueueEmail } from "../../../common/services/emailOutbox.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { dateRangeFilter, filtersWhere, idFilter, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { moneyText } from "../../../common/utils/money.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { publishNotifications } from "../../../common/services/notification.service.js";
import { findDocumentImages } from "../../app/settings/companyImages.js";
import { reverseReturn, returnToStock } from "../../inventory/stock/stockLedger.js";
import { notifyLowStockCrossings, removedByProduct } from "../../inventory/stock/stockAlerts.js";
import { dateText, saleNumber, STATES as SALE_STATES, todayText, toDateValue } from "../../sales/sales/salesTerms.js";
import {
  ACTION_NAMES,
  addDaysText,
  assertCreditLimit,
  assertDraft,
  assertTransition,
  CANCEL_REASON_SCOPES,
  chargeAccountSubject,
  conceptLines,
  CREDIT_KIND_NAMES,
  CREDIT_KINDS,
  customerSnapshot,
  DOCUMENT_TYPES,
  documentNumber,
  EMAIL_STATE_NAMES,
  emailRecipients,
  FIRST_NUMBER_SETTINGS,
  historyRow,
  lineDescription,
  MESSAGES,
  netTotal,
  nextNumber,
  NOTE_REASON_SCOPES,
  noteTotals,
  parseDocumentNumber,
  returnableLines,
  returnLines,
  STATE_NAMES,
  STATES,
  TYPE_NAMES,
} from "./documentsTerms.js";
import { renderChargeAccountPdf } from "./chargeAccountPdf.js";
import { LOT_IDENTITY_SELECT, lotIdentity, PRODUCT_IDENTITY_SELECT } from "../../inventory/stock/lotIdentity.js";

const FIRST_NUMBER = SETTINGS.CHARGE_ACCOUNT_FIRST_NUMBER;
const TERM_DAYS = SETTINGS.PAYMENT_TERM_DAYS;
const notDeleted = { not: DELETED_STATUS };
const PARENT_SELECT = Object.freeze({ select: { bdo_id: true, bdo_type: true, bdo_number: true, bdo_issue_date: true } });

// — Lectura —

export const DOCUMENT_SORT_FIELDS = Object.freeze({
  number: (dir) => [{ bdo_number: dir }, { bdo_id: dir }],
  issueDate: (dir) => [{ bdo_issue_date: dir }, { bdo_id: dir }],
  dueDate: (dir) => [{ bdo_due_date: dir }, { bdo_id: dir }],
  total: (dir) => [{ bdo_total: dir }, { bdo_id: "desc" }],
});

const LIST_SELECT = Object.freeze({
  bdo_id: true,
  bdo_type: true,
  bdo_number: true,
  cus_id: true,
  sal_id: true,
  bdo_state: true,
  bdo_issue_date: true,
  bdo_due_date: true,
  bdo_total: true,
  bdo_customer_snapshot: true,
  bdo_issued_at: true,
  bdo_parent_id: true,
  bdo_credit_kind: true,
  tbl_billing_documents: PARENT_SELECT,
});

/** Número visible; un borrador de nota no tiene número: "Nota crédito (borrador)". */
const displayNumber = (type, number) => documentNumber(type, number) ?? `${TYPE_NAMES[type][0].toUpperCase()}${TYPE_NAMES[type].slice(1)} (borrador)`;

const toDto = (row) => ({
  bdoId: row.bdo_id,
  type: row.bdo_type,
  number: row.bdo_number,
  numberText: displayNumber(row.bdo_type, row.bdo_number),
  parentId: row.bdo_parent_id ?? null,
  parentNumberText: row.tbl_billing_documents ? documentNumber(row.tbl_billing_documents.bdo_type, row.tbl_billing_documents.bdo_number) : null,
  creditKind: row.bdo_credit_kind ?? null,
  creditKindName: row.bdo_credit_kind ? CREDIT_KIND_NAMES[row.bdo_credit_kind] : null,
  cusId: row.cus_id,
  customerName: row.bdo_customer_snapshot?.businessName ?? null,
  customerDocument: row.bdo_customer_snapshot?.document ?? null,
  salId: row.sal_id,
  saleNumber: row.sal_id ? saleNumber(row.sal_id) : null,
  state: row.bdo_state,
  stateName: STATE_NAMES[row.bdo_state],
  issueDate: dateText(row.bdo_issue_date),
  dueDate: dateText(row.bdo_due_date),
  total: moneyText(row.bdo_total),
  issuedAt: row.bdo_issued_at,
});

/**
 * Filtros del listado. `type` es la pestaña del tipo (por defecto, cuentas de cobro; U4) y `state` la del
 * workflow; `parentId` muestra las notas de una cuenta.
 */
export const documentListQuery = ({ sortField, sortOrder, number, cusId, dateFrom, dateTo, state, type, parentId }) => {
  const parsed = number ? parseDocumentNumber(number) : null;
  const base = filtersWhere({ sta_id: notDeleted }, [
    number ? { bdo_number: parsed ?? 0 } : null,
    idFilter("cus_id", cusId),
    idFilter("bdo_parent_id", parentId),
    dateRangeFilter("bdo_issue_date", dateFrom, dateTo),
  ]);
  const where = { AND: [base, { bdo_type: type || DOCUMENT_TYPES.CHARGE_ACCOUNT }] };
  return {
    base,
    where,
    whereWithState: state ? { AND: [where, { bdo_state: state }] } : where,
    orderBy: resolveOrderBy(DOCUMENT_SORT_FIELDS, sortField, sortOrder ?? -1, "number"),
  };
};

const countBy = async (field, where) => {
  const groups = await prisma.tbl_billing_documents.groupBy({ by: [field], where, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g[field], g._count._all]));
};

export const paginationDocuments = async ({ first, rows, page, limit, ...filters }) => {
  const { base, where, whereWithState, orderBy } = documentListQuery(filters);
  const [result, stateCounts, typeCounts] = await Promise.all([
    paginate(prisma.tbl_billing_documents, { where: whereWithState, select: LIST_SELECT, orderBy }, { first, rows, page, limit }),
    countBy("bdo_state", where),
    countBy("bdo_type", base),
  ]);
  return { ...result, results: result.results.map(toDto), stateCounts, typeCounts };
};

const NOTE_SELECT = Object.freeze({ bdo_id: true, bdo_type: true, bdo_number: true, bdo_state: true, bdo_total: true, bdo_credit_kind: true, bdo_issue_date: true });

const DETAIL_INCLUDE = Object.freeze({
  tbl_billing_document_lines: {
    orderBy: { bdl_order: "asc" },
    include: { tbl_billing_line_serials: { orderBy: { bls_id: "asc" }, select: { ser_id: true, tbl_inventory_serials: { select: { ser_serial: true } } } } },
  },
  tbl_billing_document_history: { orderBy: { bdh_create_at: "asc" }, include: { tbl_users: USER_NAME_SELECT } },
  tbl_billing_documents: PARENT_SELECT,
  other_tbl_billing_documents: { where: { sta_id: notDeleted }, orderBy: { bdo_id: "asc" }, select: NOTE_SELECT },
});

const lineDto = (l) => ({
  bdlId: l.bdl_id,
  order: l.bdl_order,
  sllId: l.sll_id,
  prdId: l.prd_id,
  lotId: l.lot_id,
  itemCode: l.bdl_item_code,
  name: l.bdl_name,
  description: l.bdl_description,
  concept: l.bdl_concept,
  restock: l.bdl_restock,
  serIds: (l.tbl_billing_line_serials ?? []).map((s) => s.ser_id),
  serials: (l.tbl_billing_line_serials ?? []).map((s) => s.tbl_inventory_serials.ser_serial),
  quantity: l.bdl_quantity,
  unitPrice: moneyText(l.bdl_unit_price),
  subtotal: moneyText(l.bdl_subtotal),
  vat: moneyText(l.bdl_vat),
  total: moneyText(l.bdl_total),
});

const noteDto = (n) => ({
  bdoId: n.bdo_id,
  type: n.bdo_type,
  numberText: displayNumber(n.bdo_type, n.bdo_number),
  state: n.bdo_state,
  stateName: STATE_NAMES[n.bdo_state],
  creditKind: n.bdo_credit_kind ?? null,
  issueDate: dateText(n.bdo_issue_date),
  total: moneyText(n.bdo_total),
});

const detailDto = (row) => {
  const reason = row.trr_id ? transitionReasonById(row.trr_id) : null;
  const notes = row.other_tbl_billing_documents ?? [];
  const parent = row.tbl_billing_documents;
  return {
    ...toDto(row),
    subtotal: moneyText(row.bdo_subtotal),
    vat: moneyText(row.bdo_vat),
    customer: row.bdo_customer_snapshot,
    issuer: row.bdo_issuer_snapshot,
    trrId: row.trr_id ?? null,
    reasonName: reason?.name ?? null,
    observation: row.bdo_reason_observation ?? null,
    parent: parent ? { bdoId: parent.bdo_id, numberText: documentNumber(parent.bdo_type, parent.bdo_number), issueDate: dateText(parent.bdo_issue_date) } : null,
    notes: notes.map(noteDto),
    netTotal: row.bdo_type === DOCUMENT_TYPES.CHARGE_ACCOUNT ? moneyText(netTotal(row.bdo_total, notes)) : null,
    lines: row.tbl_billing_document_lines.map(lineDto),
    history: row.tbl_billing_document_history.map((h) => ({
      action: h.bdh_action,
      actionName: ACTION_NAMES[h.bdh_action] ?? h.bdh_action,
      toState: h.bdh_to_state,
      toStateName: STATE_NAMES[h.bdh_to_state],
      reasonName: h.trr_id ? (transitionReasonById(h.trr_id)?.name ?? null) : null,
      observation: h.bdh_observation,
      createdAt: h.bdh_create_at,
      createdByName: userFullName(h.tbl_users),
    })),
  };
};

const findDocument = async (bdoId) => {
  const row = await prisma.tbl_billing_documents.findFirst({ where: { bdo_id: bdoId, sta_id: notDeleted }, include: DETAIL_INCLUDE });
  if (!row) throw notFound(MESSAGES.documentNotFound);
  return row;
};

export const getDocument = async (bdoId) => detailDto(await findDocument(bdoId));

/** Cuenta de cobro vigente de una venta (para el detalle de la venta), o null. */
export const findActiveChargeAccount = async (salId, client = prisma) => {
  const row = await client.tbl_billing_documents.findFirst({
    where: { bdo_active_sal_id: salId },
    select: { bdo_id: true, bdo_type: true, bdo_number: true, bdo_state: true, bdo_issue_date: true, bdo_total: true },
  });
  return row
    ? {
        bdoId: row.bdo_id,
        number: row.bdo_number,
        numberText: documentNumber(row.bdo_type, row.bdo_number),
        state: row.bdo_state,
        issueDate: dateText(row.bdo_issue_date),
        total: moneyText(row.bdo_total),
      }
    : null;
};

const reasonOptions = (scope) => reasonsOfScope(scope).map((r) => ({ trrId: r.id, name: r.name, requiresObservation: r.requiresObservation }));

/** Motivos de anulación del tipo (la cuenta, o las notas). */
export const getCancelReasons = (type = DOCUMENT_TYPES.CHARGE_ACCOUNT) => reasonOptions(CANCEL_REASON_SCOPES[type] ?? CANCEL_REASON_SCOPES.CHARGE_ACCOUNT);

/** Motivos de la nota crédito o débito (N11). */
export const getNoteReasons = (type) => reasonOptions(NOTE_REASON_SCOPES[type]);

// — PDF —

const PDF_TITLES = Object.freeze({ CHARGE_ACCOUNT: "CUENTA DE COBRO", CREDIT_NOTE: "NOTA CREDITO", DEBIT_NOTE: "NOTA DEBITO" });

const pdfFileName = (row) => {
  const customer = String(row.bdo_customer_snapshot?.businessName ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 .-]/g, "")
    .trim()
    .slice(0, 60);
  const suffix = customer ? ` - ${customer}` : "";
  return `${PDF_TITLES[row.bdo_type]} N.${row.bdo_number}${suffix}.pdf`;
};

/** El PDF del documento, con el diseño de la cuenta de cobro de muestra (ANALISIS_CUENTA_COBRO; N13). */
export const getDocumentPdf = async (bdoId) => {
  const row = await findDocument(bdoId);
  if (row.bdo_state === STATES.DRAFT) throw httpError(409, MESSAGES.draftWithoutPdf);
  const images = await findDocumentImages();
  const document = detailDto(row);
  const buffer = await renderChargeAccountPdf({ document, images });
  return { buffer, contentType: "application/pdf", fileName: pdfFileName(row) };
};

// — Transiciones —

const historyTarget = {
  model: "tbl_billing_document_history",
  keyField: "bdh_idempotency_key",
  hashField: "bdh_idempotency_hash",
  ownerField: "bdh_create_by",
  replay: async (row) => {
    const document = await prisma.tbl_billing_documents.findUnique({ where: { bdo_id: row.bdo_id }, select: { bdo_type: true, bdo_number: true, sal_id: true, bdo_total: true } });
    const type = document?.bdo_type ?? DOCUMENT_TYPES.CHARGE_ACCOUNT;
    const messages = { create: MESSAGES.noteSaved(type), issue: MESSAGES.issuedOf(type), cancel: MESSAGES.cancelledOf(type) };
    return {
      message: messages[row.bdh_action],
      bdoId: row.bdo_id,
      number: document?.bdo_number ?? null,
      numberText: document ? displayNumber(document.bdo_type, document.bdo_number) : null,
      salId: document?.sal_id ?? null,
      state: row.bdh_to_state,
      total: document ? moneyText(document.bdo_total) : null,
    };
  },
};

/**
 * Datos de la empresa al emitir (INV-B3), leídos bajo el bloqueo; falta uno obligatorio → 400. Lleva el
 * primer número del tipo que se emite.
 */
const issuerSnapshot = async (tx, firstNumber = FIRST_NUMBER) => {
  const keys = [...ISSUER_SETTING_KEYS, TERM_DAYS.key, firstNumber.key];
  const rows = await tx.tbl_settings.findMany({ where: { set_key: { in: keys } }, select: { set_key: true, set_value: true } });
  const stored = new Map(rows.map((r) => [r.set_key, r.set_value]));
  const values = {};
  for (const key of keys) {
    const definition = settingByKey(key);
    const value = parseSettingValue(definition, stored.get(key) ?? definition.defaultValue);
    if (value === null) throw httpError(400, MESSAGES.missingSetting(definition.name));
    values[key] = value;
  }
  return values;
};

const SALE_INCLUDE = Object.freeze({
  tbl_customers: { include: { tbl_identity_document_types: { select: { idt_key: true } } } },
  tbl_customer_addresses: { include: { tbl_municipalities: { include: { tbl_departments: { select: { dep_name: true } } } } } },
  tbl_sale_lines: {
    orderBy: { sll_order: "asc" },
    include: {
      tbl_products: {
        select: {
          prd_code: true,
          prd_name: true,
          prd_usage: true,
          prd_sanitary_registration: true,
          prd_tracks_expiry: true,
          ...PRODUCT_IDENTITY_SELECT,
        },
      },
      tbl_inventory_lots: { select: { lot_expiry_date: true, ...LOT_IDENTITY_SELECT } },
    },
  },
});

/** Las líneas de la venta, copiadas tal cual para imprimir (SPEC_COBRO: la cuenta copia la venta). */
const linesFromSale = (saleLines) =>
  saleLines.map((line, i) => {
    const product = line.tbl_products;
    const lot = line.tbl_inventory_lots;
    // Marca, laboratorio y registro del lote vendido, no los de hoy del producto (DESGLOSE_LOTE_MARCA_REGISTRO).
    const identity = lotIdentity(lot, product);
    return {
      bdl_order: i + 1,
      sll_id: line.sll_id,
      prd_id: line.prd_id,
      lot_id: line.lot_id,
      bdl_item_code: product.prd_code,
      bdl_name: product.prd_name,
      bdl_description: lineDescription({
        laboratory: identity.laboratoryName,
        brand: identity.brandName,
        lotNumber: lot?.lot_number,
        expiryDate: lot?.lot_expiry_date,
        tracksExpiry: product.prd_tracks_expiry,
        sanitaryRegistration: identity.sanitaryRegistration,
        usage: product.prd_usage,
      }),
      bdl_quantity: line.sll_quantity,
      bdl_unit_price: line.sll_unit_price,
      bdl_vat_rate: line.sll_vat_rate,
      bdl_subtotal: line.sll_subtotal,
      bdl_vat: line.sll_vat,
      bdl_total: line.sll_total,
    };
  });

/**
 * Emitir la cuenta de cobro de una venta despachada. Bajo el bloqueo de VENTA → PARAMETRO: guardas
 * (despachada, sin otra cuenta vigente, parámetros completos), consecutivo, copias y líneas.
 */
export const issueChargeAccount = async ({ salId, ctx, idempotencyKey, now = new Date() }) =>
  runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { salId, action: "issue" },
    execute: (idempotencyData) =>
      withLockedTransaction({ VENTA: salId, PARAMETRO: FIRST_NUMBER.id }, async (tx) => {
        const sale = await tx.tbl_sales.findUnique({ where: { sal_id: salId }, include: SALE_INCLUDE });
        if (!sale || sale.sta_id === DELETED_STATUS) throw notFound(MESSAGES.saleNotFound);
        if (sale.sal_state !== SALE_STATES.DISPATCHED) throw httpError(409, MESSAGES.saleNotDispatched);
        if (!sale.tbl_sale_lines.length) throw httpError(409, MESSAGES.saleWithoutLines);
        const active = await findActiveChargeAccount(salId, tx);
        if (active) throw httpError(409, `La venta ${saleNumber(salId)} ya tiene la cuenta de cobro ${active.numberText}.`);

        const issuer = await issuerSnapshot(tx);
        const last = await tx.tbl_billing_documents.aggregate({ where: { bdo_type: DOCUMENT_TYPES.CHARGE_ACCOUNT }, _max: { bdo_number: true } });
        const number = nextNumber(issuer[FIRST_NUMBER.key], last._max.bdo_number);
        const issueDate = todayText(now);
        const rule = assertTransition("issue", null);

        const created = await tx.tbl_billing_documents.create({
          data: {
            bdo_type: DOCUMENT_TYPES.CHARGE_ACCOUNT,
            bdo_number: number,
            cus_id: sale.cus_id,
            sal_id: salId,
            cad_id: sale.cad_id,
            bdo_state: rule.to,
            bdo_issue_date: toDateValue(issueDate),
            bdo_due_date: toDateValue(addDaysText(issueDate, issuer[TERM_DAYS.key])),
            bdo_subtotal: sale.sal_subtotal,
            bdo_vat: sale.sal_vat,
            bdo_total: sale.sal_total,
            bdo_customer_snapshot: customerSnapshot(sale.tbl_customers, sale.tbl_customer_addresses),
            bdo_issuer_snapshot: issuer,
            bdo_issued_at: now,
            bdo_create_by: ctx.useId,
            bdo_update_by: ctx.useId,
            tbl_billing_document_lines: { create: linesFromSale(sale.tbl_sale_lines) },
          },
          select: { bdo_id: true },
        });
        await tx.tbl_billing_document_history.create({ data: { ...historyRow({ bdoId: created.bdo_id, action: "issue", from: null, ctx }), ...idempotencyData } });
        const numberText = documentNumber(DOCUMENT_TYPES.CHARGE_ACCOUNT, number);
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.BILLING_DOCUMENT,
          recordId: created.bdo_id,
          operation: AUDIT_OPERATIONS.ISSUE,
          ctx,
          changes: [
            { field: "bdo_number", oldValue: null, newValue: numberText },
            { field: "sal_id", oldValue: null, newValue: saleNumber(salId) },
            { field: "bdo_total", oldValue: null, newValue: moneyText(sale.sal_total) },
          ],
        });
        return { message: MESSAGES.issued, bdoId: created.bdo_id, number, numberText, salId, state: rule.to };
      }),
  });

// — Notas crédito y débito (DESGLOSE_COBRO_ETAPA2) —

const uniqueSorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a - b);

/** La cuenta que corrige una nota, con sus líneas y sus notas no eliminadas. */
const loadAccount = async (client, bdoId) => {
  const row = await client.tbl_billing_documents.findUnique({
    where: { bdo_id: bdoId },
    include: { tbl_billing_document_lines: { orderBy: { bdl_order: "asc" } }, other_tbl_billing_documents: { where: { sta_id: notDeleted }, select: NOTE_SELECT } },
  });
  if (!row || row.sta_id === DELETED_STATUS || row.bdo_type !== DOCUMENT_TYPES.CHARGE_ACCOUNT) throw notFound(MESSAGES.parentNotFound);
  return row;
};

const accountText = (account) => documentNumber(account.bdo_type, account.bdo_number);

/** Líneas devueltas en notas crédito EMITIDAS de la cuenta (las anuladas y los borradores no cuentan). */
const issuedReturns = async (client, parentId) => {
  const rows = await client.tbl_billing_document_lines.findMany({
    where: { sll_id: { not: null }, tbl_billing_documents: { bdo_parent_id: parentId, bdo_type: DOCUMENT_TYPES.CREDIT_NOTE, bdo_state: STATES.ISSUED } },
    select: { sll_id: true, bdl_quantity: true, tbl_billing_line_serials: { select: { ser_id: true } } },
  });
  return rows.map((r) => ({ sll_id: r.sll_id, bdl_quantity: r.bdl_quantity, serIds: r.tbl_billing_line_serials.map((s) => s.ser_id) }));
};

/** Seriales vendidos en cada línea de la venta: Map sll_id → [{ serId, serial }]. */
const saleSerials = async (client, sllIds) => {
  const map = new Map();
  if (!sllIds.length) return map;
  const rows = await client.tbl_sale_line_serials.findMany({
    where: { sll_id: { in: sllIds } },
    orderBy: { sls_id: "asc" },
    select: { sll_id: true, ser_id: true, tbl_inventory_serials: { select: { ser_serial: true } } },
  });
  for (const r of rows) map.set(r.sll_id, [...(map.get(r.sll_id) ?? []), { serId: r.ser_id, serial: r.tbl_inventory_serials.ser_serial }]);
  return map;
};

const lotNumbers = async (client, lotIds) => {
  const ids = uniqueSorted(lotIds);
  if (!ids.length) return new Map();
  const rows = await client.tbl_inventory_lots.findMany({ where: { lot_id: { in: ids } }, select: { lot_id: true, lot_number: true } });
  return new Map(rows.map((r) => [r.lot_id, r.lot_number]));
};

/** Lo que se puede devolver de la cuenta (N3, N4). */
const returnableOf = async (client, account) => {
  const lines = account.tbl_billing_document_lines.filter((l) => l.sll_id);
  const [returned, serials, lots] = await Promise.all([
    issuedReturns(client, account.bdo_id),
    saleSerials(
      client,
      lines.map((l) => l.sll_id)
    ),
    lotNumbers(
      client,
      lines.map((l) => l.lot_id)
    ),
  ]);
  return { returnable: returnableLines(lines, returned, serials), lots };
};

/** Líneas de la cuenta con lo despachado, lo devuelto y lo disponible, para el diálogo de la nota. */
export const getReturnableLines = async (bdoId) => {
  const account = await loadAccount(prisma, bdoId);
  const { returnable, lots } = await returnableOf(prisma, account);
  return {
    bdoId: account.bdo_id,
    numberText: accountText(account),
    lines: [...returnable.values()].map((l) => ({
      sllId: l.sllId,
      itemCode: l.itemCode,
      name: l.name,
      description: l.description,
      lotNumber: lots.get(l.lotId) ?? null,
      hasLot: Boolean(l.lotId),
      dispatched: l.dispatched,
      returned: l.returned,
      available: l.available,
      unitPrice: moneyText(l.unitPrice),
      tracksSerial: l.tracksSerial,
      serials: l.serials,
    })),
  };
};

/** Motivo de la nota del ámbito de su tipo (N11), con su observación si la exige. */
const assertNoteReason = (type, trrId, observation) => {
  const reason = transitionReasonById(trrId);
  if (!reason || reason.scope !== NOTE_REASON_SCOPES[type]) throw httpError(400, MESSAGES.noteReasonRequired);
  if (reason.requiresObservation && !observation) throw httpError(400, MESSAGES.noteObservationRequired);
  return reason;
};

/** Clase de la nota: la nota crédito la exige; la débito no la tiene. */
const creditKindOf = (type, creditKind) => {
  if (type === DOCUMENT_TYPES.DEBIT_NOTE) return null;
  if (!Object.values(CREDIT_KINDS).includes(creditKind)) throw httpError(400, MESSAGES.creditKindRequired);
  return creditKind;
};

/** Líneas y totales de la nota, validados contra la cuenta (tope y devoluciones; N2, N3). */
const resolveNote = async (client, { account, type, creditKind, lines, excludeId = null }) => {
  let resolved;
  if (creditKind === CREDIT_KINDS.RETURN) {
    const { returnable, lots } = await returnableOf(client, account);
    resolved = returnLines(lines, returnable, lots);
  } else {
    resolved = conceptLines(lines);
  }
  const totals = noteTotals(resolved.map((l) => l.data));
  if (type === DOCUMENT_TYPES.CREDIT_NOTE) {
    const others = account.other_tbl_billing_documents.filter((n) => n.bdo_id !== excludeId);
    assertCreditLimit({ total: totals.total, accountTotal: account.bdo_total, notes: others, accountText: accountText(account) });
  }
  return { lines: resolved, totals };
};

const lineCreates = (lines) => lines.map((l) => ({ ...l.data, ...(l.serIds.length ? { tbl_billing_line_serials: { create: l.serIds.map((ser_id) => ({ ser_id })) } } : {}) }));

const linesAuditText = (lines) =>
  lines
    .map((l) => {
      const what = l.data.bdl_concept ?? `${l.data.bdl_item_code} × ${l.data.bdl_quantity}${l.data.bdl_restock === false ? " (no vuelve)" : ""}`;
      return `${what}: ${moneyText(l.data.bdl_total)}`;
    })
    .join("; ");

const noteAudit = ({ type, account, creditKind, reason, observation, totals, lines }) => ({
  bdo_type: TYPE_NAMES[type],
  bdo_parent_id: accountText(account),
  bdo_credit_kind: creditKind ? CREDIT_KIND_NAMES[creditKind] : null,
  trr_id: observation ? `${reason.name}: ${observation}` : reason.name,
  bdo_total: moneyText(totals.total),
  lines: linesAuditText(lines),
});

const NOTE_AUDIT_FIELDS = Object.freeze(["bdo_type", "bdo_parent_id", "bdo_credit_kind", "trr_id", "bdo_total", "lines"]);

const auditChanges = (before, after) =>
  NOTE_AUDIT_FIELDS.filter((f) => (before?.[f] ?? null) !== (after[f] ?? null)).map((f) => ({ field: f, oldValue: before?.[f] ?? null, newValue: after[f] ?? null }));

/** Vista de bitácora de un borrador guardado (para comparar al editarlo). */
const storedNoteAudit = (note, account) => {
  const reason = note.trr_id ? transitionReasonById(note.trr_id) : null;
  return noteAudit({
    type: note.bdo_type,
    account,
    creditKind: note.bdo_credit_kind,
    reason: reason ?? { name: "" },
    observation: note.bdo_reason_observation,
    totals: { total: note.bdo_total },
    lines: note.tbl_billing_document_lines.map((l) => ({ data: l })),
  });
};

const NOTE_DETAIL_INCLUDE = Object.freeze({
  tbl_billing_document_lines: {
    orderBy: { bdl_order: "asc" },
    include: { tbl_billing_line_serials: { select: { ser_id: true } }, tbl_sale_lines: { select: { sll_unit_cost: true } } },
  },
});

const loadNote = async (client, bdoId) => {
  const row = await client.tbl_billing_documents.findUnique({ where: { bdo_id: bdoId }, include: NOTE_DETAIL_INCLUDE });
  if (!row || row.sta_id === DELETED_STATUS || !row.bdo_parent_id) throw notFound(MESSAGES.noteNotFound);
  return row;
};

/**
 * Crea (sin bdoId) o edita un borrador de nota (U2). Bajo el bloqueo de la cuenta (y de la nota): la
 * cuenta debe estar emitida; las líneas se validan contra ella (tope de la nota crédito, lo devolvible)
 * y se reemplazan enteras. Un borrador no mueve inventario ni toma número.
 */
export const saveNote = async ({ bdoId, input, ctx, idempotencyKey, now = new Date() }) => {
  const { parentId, type } = input;
  const reason = assertNoteReason(type, input.trrId, input.observation);
  const creditKind = creditKindOf(type, input.creditKind);
  const observation = input.observation || null;

  const work = async (tx, idempotencyData) => {
    const account = await loadAccount(tx, parentId);
    if (account.bdo_state !== STATES.ISSUED) throw httpError(409, MESSAGES.parentNotIssued);
    const { lines, totals } = await resolveNote(tx, { account, type, creditKind, lines: input.lines, excludeId: bdoId || null });
    const header = {
      bdo_credit_kind: creditKind,
      trr_id: reason.id,
      bdo_reason_observation: observation,
      bdo_subtotal: totals.subtotal,
      bdo_vat: totals.vat,
      bdo_total: totals.total,
      bdo_update_by: ctx.useId,
    };
    const after = noteAudit({ type, account, creditKind, reason, observation, totals, lines });

    if (!bdoId) {
      const created = await tx.tbl_billing_documents.create({
        data: {
          ...header,
          bdo_type: type,
          cus_id: account.cus_id,
          cad_id: account.cad_id,
          bdo_parent_id: parentId,
          bdo_state: STATES.DRAFT,
          bdo_issue_date: toDateValue(todayText(now)),
          bdo_create_by: ctx.useId,
          tbl_billing_document_lines: { create: lineCreates(lines) },
        },
        select: { bdo_id: true },
      });
      await tx.tbl_billing_document_history.create({
        data: { bdo_id: created.bdo_id, bdh_action: "create", bdh_from_state: null, bdh_to_state: STATES.DRAFT, bdh_create_by: ctx.useId, ...idempotencyData },
      });
      await writeAudit(tx, { entity: AUDIT_ENTITIES.BILLING_DOCUMENT, recordId: created.bdo_id, operation: AUDIT_OPERATIONS.CREATE, ctx, changes: auditChanges(null, after) });
      return { message: MESSAGES.noteSaved(type), bdoId: created.bdo_id, numberText: displayNumber(type, null), state: STATES.DRAFT, total: moneyText(totals.total) };
    }

    const before = await loadNote(tx, bdoId);
    if (before.bdo_parent_id !== parentId) throw httpError(409, MESSAGES.parentChanged);
    if (before.bdo_type !== type) throw httpError(409, MESSAGES.parentChanged);
    assertDraft(before.bdo_state, type, "edita");
    const oldLineIds = before.tbl_billing_document_lines.map((l) => l.bdl_id);
    if (oldLineIds.length) {
      await tx.tbl_billing_line_serials.deleteMany({ where: { bdl_id: { in: oldLineIds } } });
      await tx.tbl_billing_document_lines.deleteMany({ where: { bdo_id: bdoId } });
    }
    await tx.tbl_billing_documents.update({ where: { bdo_id: bdoId }, data: { ...header, tbl_billing_document_lines: { create: lineCreates(lines) } } });
    const changes = auditChanges(storedNoteAudit(before, account), after);
    if (changes.length) await writeAudit(tx, { entity: AUDIT_ENTITIES.BILLING_DOCUMENT, recordId: bdoId, operation: AUDIT_OPERATIONS.UPDATE, ctx, changes });
    return { message: MESSAGES.noteSaved(type), bdoId, numberText: displayNumber(type, null), state: STATES.DRAFT, total: moneyText(totals.total) };
  };

  if (bdoId) return withLockedTransaction({ DOCUMENTO_COBRO: [parentId, bdoId] }, (tx) => work(tx, {}), { idempotent: true });
  return runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { action: "create", ...input },
    execute: (idempotencyData) => withLockedTransaction({ DOCUMENTO_COBRO: parentId }, (tx) => work(tx, idempotencyData)),
  });
};

/** Eliminar un borrador de nota (lógico). Una nota emitida se anula. */
export const deleteNote = async ({ bdoId, ctx }) =>
  withLockedTransaction({ DOCUMENTO_COBRO: bdoId }, async (tx) => {
    const note = await loadNote(tx, bdoId);
    assertDraft(note.bdo_state, note.bdo_type, "elimina");
    await tx.tbl_billing_documents.update({
      where: { bdo_id: bdoId },
      data: { sta_id: DELETED_STATUS, bdo_delete_by: ctx.useId, bdo_delete_at: new Date(), bdo_update_by: ctx.useId },
    });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.BILLING_DOCUMENT,
      recordId: bdoId,
      operation: AUDIT_OPERATIONS.DELETE,
      ctx,
      changes: [{ field: "sta_id", oldValue: note.sta_id, newValue: DELETED_STATUS }],
    });
    return { message: MESSAGES.noteDeleted, bdoId };
  });

/** Líneas que vuelven a existencias (las que mueven inventario al emitir o anular). */
const restockLines = (note) => note.tbl_billing_document_lines.filter((l) => l.bdl_restock && l.lot_id);

/** Nota y lo que hay que bloquear, leídos antes del bloqueo (se verifican después, como el despacho). */
const noteLockTargets = async (bdoId) => {
  const note = await loadNote(prisma, bdoId);
  const restock = restockLines(note);
  return { type: note.bdo_type, parentId: note.bdo_parent_id, productIds: uniqueSorted(restock.map((l) => l.prd_id)), lotIds: uniqueSorted(restock.map((l) => l.lot_id)) };
};

const noteLocks = (bdoId, targets, extra = {}) => ({
  DOCUMENTO_COBRO: [targets.parentId, bdoId],
  ...(targets.productIds.length ? { PRODUCTO: targets.productIds } : {}),
  ...(targets.lotIds.length ? { LOTE: targets.lotIds } : {}),
  ...extra,
});

/** Lee la nota bajo bloqueo y verifica que cuenta, productos y lotes sean los que se bloquearon. */
const loadLockedNote = async (tx, bdoId, targets) => {
  const note = await loadNote(tx, bdoId);
  const restock = restockLines(note);
  const same = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);
  if (
    note.bdo_parent_id !== targets.parentId ||
    !same(uniqueSorted(restock.map((l) => l.prd_id)), targets.productIds) ||
    !same(uniqueSorted(restock.map((l) => l.lot_id)), targets.lotIds)
  ) {
    throw httpError(409, MESSAGES.changedWhileLocking);
  }
  return note;
};

/** Las líneas guardadas, como entrada de returnLines (para volver a validarlas al emitir). */
const storedReturnInput = (note) =>
  note.tbl_billing_document_lines.map((l) => ({
    sllId: l.sll_id,
    quantity: l.bdl_quantity,
    restock: Boolean(l.bdl_restock),
    serIds: l.tbl_billing_line_serials.map((s) => s.ser_id),
  }));

const storedConceptInput = (note) => note.tbl_billing_document_lines.map((l) => ({ concept: l.bdl_concept, amount: l.bdl_unit_price }));

/**
 * Emitir una nota (U2, N1-N9): bajo el bloqueo de la cuenta y la nota → productos y lotes que vuelven a
 * existencias → el primer número del tipo. Vuelve a validar el tope y lo devolvible, toma el consecutivo,
 * copia el cliente de la cuenta y la empresa vigente, y devuelve al inventario lo que vuelve a existencias.
 */
export const issueNote = async ({ bdoId, ctx, idempotencyKey, now = new Date() }) => {
  const targets = await noteLockTargets(bdoId);
  const firstNumber = FIRST_NUMBER_SETTINGS[targets.type];
  return runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { bdoId, action: "issue" },
    execute: (idempotencyData) =>
      withLockedTransaction(noteLocks(bdoId, targets, { PARAMETRO: firstNumber.id }), async (tx) => {
        const note = await loadLockedNote(tx, bdoId, targets);
        const type = note.bdo_type;
        const rule = assertTransition("issue", note.bdo_state, type);
        const account = await loadAccount(tx, note.bdo_parent_id);
        if (account.bdo_state !== STATES.ISSUED) throw httpError(409, MESSAGES.parentNotIssued);
        // Las notas emitidas mientras tanto pueden haber cambiado el tope o lo devolvible (N2, N3).
        const input = note.bdo_credit_kind === CREDIT_KINDS.RETURN ? storedReturnInput(note) : storedConceptInput(note);
        const { totals } = await resolveNote(tx, { account, type, creditKind: note.bdo_credit_kind, lines: input, excludeId: bdoId });

        const issuer = await issuerSnapshot(tx, firstNumber);
        const last = await tx.tbl_billing_documents.aggregate({ where: { bdo_type: type }, _max: { bdo_number: true } });
        const number = nextNumber(issuer[firstNumber.key], last._max.bdo_number);
        const issueDate = todayText(now);
        await tx.tbl_billing_documents.update({
          where: { bdo_id: bdoId },
          data: {
            bdo_number: number,
            bdo_state: rule.to,
            bdo_issue_date: toDateValue(issueDate),
            bdo_due_date: type === DOCUMENT_TYPES.DEBIT_NOTE ? toDateValue(addDaysText(issueDate, issuer[TERM_DAYS.key])) : null,
            bdo_subtotal: totals.subtotal,
            bdo_vat: totals.vat,
            bdo_total: totals.total,
            bdo_customer_snapshot: account.bdo_customer_snapshot,
            bdo_issuer_snapshot: issuer,
            bdo_issued_at: now,
            bdo_update_by: ctx.useId,
          },
        });
        await returnToStock(tx, {
          bdoId,
          lines: restockLines(note).map((l) => ({
            bdlId: l.bdl_id,
            lotId: l.lot_id,
            quantity: l.bdl_quantity,
            unitCost: l.tbl_sale_lines?.sll_unit_cost ?? null,
            serIds: l.tbl_billing_line_serials.map((s) => s.ser_id),
          })),
          ctx,
          serialMessage: MESSAGES.serialNotSold,
        });
        await tx.tbl_billing_document_history.create({ data: { ...historyRow({ bdoId, action: "issue", from: note.bdo_state, ctx, type }), ...idempotencyData } });
        const numberText = documentNumber(type, number);
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.BILLING_DOCUMENT,
          recordId: bdoId,
          operation: AUDIT_OPERATIONS.ISSUE,
          ctx,
          changes: [
            { field: "bdo_number", oldValue: null, newValue: numberText },
            { field: "bdo_parent_id", oldValue: null, newValue: accountText(account) },
            { field: "bdo_total", oldValue: null, newValue: moneyText(totals.total) },
          ],
        });
        return { message: MESSAGES.issuedOf(type), bdoId, number, numberText, state: rule.to };
      }),
  });
};

// — Anular (la cuenta o una nota) —

/** La cuenta no se anula con notas vivas (N10): las emitidas se anulan y los borradores se eliminan antes. */
const assertAccountWithoutNotes = async (tx, bdoId) => {
  const notes = await tx.tbl_billing_documents.findMany({
    where: { bdo_parent_id: bdoId, sta_id: notDeleted, bdo_state: { in: [STATES.DRAFT, STATES.ISSUED] } },
    orderBy: { bdo_id: "asc" },
    select: { bdo_type: true, bdo_number: true },
  });
  if (notes.length) throw httpError(409, MESSAGES.accountHasNotes(notes.map((n) => displayNumber(n.bdo_type, n.bdo_number)).join(", ")));
};

const lotLabels = async (tx, lines) => {
  const lots = await tx.tbl_inventory_lots.findMany({ where: { lot_id: { in: uniqueSorted(lines.map((l) => l.lot_id)) } }, select: { lot_id: true, lot_number: true } });
  const byId = new Map(lots.map((l) => [l.lot_id, l.lot_number]));
  return (line) => (byId.get(line.lot_id) ? `del lote ${byId.get(line.lot_id)} de ${line.bdl_item_code}` : `de ${line.bdl_item_code}`);
};

/**
 * Anular: una cuenta sin notas vivas (la venta queda libre para emitir otra, P8) o una nota emitida
 * (N5, N6: lo que volvió a existencias sale otra vez, verificando la existencia). Conservan su número.
 */
export const cancelDocument = async ({ bdoId, trrId, observation, ctx, idempotencyKey }) => {
  const head = await prisma.tbl_billing_documents.findFirst({ where: { bdo_id: bdoId, sta_id: notDeleted }, select: { bdo_type: true } });
  if (!head) throw notFound(MESSAGES.documentNotFound);
  const reason = transitionReasonById(trrId);
  if (!reason || reason.scope !== CANCEL_REASON_SCOPES[head.bdo_type]) throw httpError(400, MESSAGES.reasonRequired);
  if (reason.requiresObservation && !observation) throw httpError(400, MESSAGES.observationRequired);

  const isAccount = head.bdo_type === DOCUMENT_TYPES.CHARGE_ACCOUNT;
  const targets = isAccount ? null : await noteLockTargets(bdoId);
  let notifications = [];
  const result = await runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { bdoId, action: "cancel", trrId, observation: observation || null },
    execute: (idempotencyData) =>
      withLockedTransaction(isAccount ? { DOCUMENTO_COBRO: bdoId } : noteLocks(bdoId, targets), async (tx) => {
        const row = isAccount
          ? await tx.tbl_billing_documents.findUnique({ where: { bdo_id: bdoId }, select: { bdo_id: true, bdo_type: true, bdo_number: true, bdo_state: true, sta_id: true } })
          : await loadLockedNote(tx, bdoId, targets);
        if (!row || row.sta_id === DELETED_STATUS) throw notFound(MESSAGES.documentNotFound);
        const type = row.bdo_type;
        const rule = assertTransition("cancel", row.bdo_state, type);
        if (isAccount) await assertAccountWithoutNotes(tx, bdoId);
        else {
          const restock = restockLines(row);
          if (restock.length) {
            const label = await lotLabels(tx, restock);
            await reverseReturn(tx, {
              bdoId,
              entries: restock.map((l) => ({
                bdlId: l.bdl_id,
                lotId: l.lot_id,
                quantity: l.bdl_quantity,
                unitCost: l.tbl_sale_lines?.sll_unit_cost ?? null,
                serIds: l.tbl_billing_line_serials.map((s) => s.ser_id),
                label: label(l),
              })),
              ctx,
              serialMessage: MESSAGES.serialResold,
            });
            // Sale mercancía: si un producto cruza su mínimo, avisa (SPEC_NOTIFICACIONES, etapa E).
            notifications = await notifyLowStockCrossings(tx, removedByProduct(restock.map((l) => ({ prdId: l.prd_id, quantity: l.bdl_quantity }))));
          }
        }
        await tx.tbl_billing_documents.update({ where: { bdo_id: bdoId }, data: { bdo_state: rule.to, bdo_update_by: ctx.useId } });
        await tx.tbl_billing_document_history.create({
          data: { ...historyRow({ bdoId, action: "cancel", from: row.bdo_state, ctx, trrId: reason.id, observation, type }), ...idempotencyData },
        });
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.BILLING_DOCUMENT,
          recordId: bdoId,
          operation: AUDIT_OPERATIONS.CANCEL,
          ctx,
          changes: [
            { field: "bdo_state", oldValue: row.bdo_state, newValue: rule.to },
            { field: "reason", oldValue: null, newValue: observation ? `${reason.name}: ${observation}` : reason.name },
          ],
        });
        return { message: MESSAGES.cancelledOf(type), bdoId, number: row.bdo_number, numberText: documentNumber(type, row.bdo_number), state: rule.to };
      }),
  });
  publishNotifications(notifications);
  return result;
};

// — Envío por correo (SPEC_NOTIFICACIONES, etapa B; DESGLOSE_CORREO_ETAPA_B; DEC-041) —

const EMAIL_HISTORY_LIMIT = 20;

/** Correo de la empresa vigente en Parámetros (para la copia), o null. */
const currentCompanyEmail = async () => {
  const definition = SETTINGS.COMPANY_EMAIL;
  const row = await prisma.tbl_settings.findUnique({ where: { set_key: definition.key }, select: { set_value: true } });
  return parseSettingValue(definition, row?.set_value ?? definition.defaultValue) || null;
};

/** Producción sin SMTP: no se puede enviar. En desarrollo, el modo vista previa sí (DEC-041). */
const mailBlocked = () => ENV.isProduction && !ENV.mail.configured;

const emailHistoryDto = (row, users) => ({
  emoId: row.emo_id,
  to: row.emo_to,
  cc: row.emo_cc,
  state: row.emo_state,
  stateName: EMAIL_STATE_NAMES[row.emo_state] ?? row.emo_state,
  attempts: row.emo_attempts,
  preview: row.emo_preview,
  lastError: row.emo_last_error,
  sentAt: row.emo_sent_at,
  createdAt: row.emo_create_at,
  createdByName: row.emo_create_by ? userFullName(users.get(row.emo_create_by)) : null,
});

/** Envíos de una cuenta de cobro, más recientes primero. El autor sale de una segunda consulta (sin FK al documento). */
const emailHistory = async (bdoId) => {
  const rows = await prisma.tbl_email_outbox.findMany({
    where: { emo_kind: EMAIL_KINDS.CHARGE_ACCOUNT, emo_ref_id: bdoId },
    orderBy: { emo_id: "desc" },
    take: EMAIL_HISTORY_LIMIT,
  });
  const userIds = [...new Set(rows.map((r) => r.emo_create_by).filter(Boolean))];
  const users = userIds.length ? await prisma.tbl_users.findMany({ where: { use_id: { in: userIds } }, select: { use_id: true, ...USER_NAME_SELECT.select } }) : [];
  const byId = new Map(users.map((u) => [u.use_id, u]));
  return rows.map((row) => emailHistoryDto(row, byId));
};

/** Datos del diálogo "Enviar por correo": destinatario propuesto, copia, estado del correo e historial. */
export const getEmailInfo = async (bdoId) => {
  const row = await prisma.tbl_billing_documents.findFirst({
    where: { bdo_id: bdoId, sta_id: { not: DELETED_STATUS }, bdo_type: DOCUMENT_TYPES.CHARGE_ACCOUNT },
    select: { bdo_id: true, bdo_type: true, bdo_number: true, bdo_state: true, cus_id: true, bdo_customer_snapshot: true },
  });
  if (!row) throw notFound(MESSAGES.notFound);
  const [customer, companyEmail, history] = await Promise.all([
    prisma.tbl_customers.findUnique({ where: { cus_id: row.cus_id }, select: { cus_email: true } }),
    currentCompanyEmail(),
    emailHistory(bdoId),
  ]);
  const defaultEmail = customer?.cus_email || row.bdo_customer_snapshot?.email || null;
  return {
    bdoId: row.bdo_id,
    numberText: documentNumber(row.bdo_type, row.bdo_number),
    state: row.bdo_state,
    canSend: row.bdo_state === STATES.ISSUED && !mailBlocked(),
    defaultTo: defaultEmail ? [defaultEmail] : [],
    companyEmail,
    mailConfigured: ENV.mail.configured,
    mailPreview: !ENV.mail.configured && !ENV.isProduction,
    history,
  };
};

const emailTarget = {
  model: "tbl_email_outbox",
  keyField: "emo_idempotency_key",
  hashField: "emo_idempotency_hash",
  ownerField: "emo_create_by",
  replay: async (row) => {
    const document = await prisma.tbl_billing_documents.findUnique({ where: { bdo_id: row.emo_ref_id }, select: { bdo_type: true, bdo_number: true } });
    return { message: MESSAGES.emailQueued(documentNumber(document?.bdo_type, document?.bdo_number), row.emo_to), emoId: row.emo_id, bdoId: row.emo_ref_id, state: row.emo_state };
  },
};

/**
 * Encola el envío de una cuenta de cobro emitida y lo despacha después del commit (DEC-041). Bloquea
 * DOCUMENTO_COBRO para no cruzarse con una anulación (P6).
 */
export const sendDocumentEmail = async ({ bdoId, to, copyCompany, ctx, idempotencyKey }) => {
  if (mailBlocked()) throw httpError(503, MESSAGES.mailNotConfigured);
  const companyEmail = copyCompany ? await currentCompanyEmail() : null;
  const recipients = emailRecipients({ to, copyCompany, companyEmail });

  const result = await runIdempotent({
    target: emailTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { bdoId, to: recipients.to, cc: recipients.cc },
    execute: (idempotencyData) =>
      withLockedTransaction({ DOCUMENTO_COBRO: bdoId }, async (tx) => {
        const row = await tx.tbl_billing_documents.findUnique({
          where: { bdo_id: bdoId },
          select: { bdo_id: true, bdo_type: true, bdo_number: true, bdo_state: true, sta_id: true, bdo_issuer_snapshot: true },
        });
        if (!row || row.sta_id === DELETED_STATUS || row.bdo_type !== DOCUMENT_TYPES.CHARGE_ACCOUNT) throw notFound(MESSAGES.notFound);
        if (row.bdo_state !== STATES.ISSUED) throw httpError(409, MESSAGES.onlyIssuedEmail);
        const numberText = documentNumber(row.bdo_type, row.bdo_number);
        const queued = await enqueueEmail(tx, {
          kind: EMAIL_KINDS.CHARGE_ACCOUNT,
          refId: bdoId,
          to: recipients.to,
          cc: recipients.cc,
          subject: chargeAccountSubject(numberText, row.bdo_issuer_snapshot),
          createdBy: ctx.useId,
          idempotencyKey: idempotencyData.emo_idempotency_key ?? null,
          idempotencyHash: idempotencyData.emo_idempotency_hash ?? null,
        });
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.BILLING_DOCUMENT,
          recordId: bdoId,
          operation: AUDIT_OPERATIONS.SEND_EMAIL,
          ctx,
          changes: [{ field: "emo_to", oldValue: null, newValue: recipients.to }, ...(recipients.cc ? [{ field: "emo_cc", oldValue: null, newValue: recipients.cc }] : [])],
        });
        return { message: MESSAGES.emailQueued(numberText, recipients.to), emoId: queued.emo_id, bdoId, state: queued.emo_state };
      }),
  });
  // Después del commit (también en el reintento idempotente: la reserva atómica evita el doble envío).
  dispatchEmail(result.emoId);
  return result;
};
