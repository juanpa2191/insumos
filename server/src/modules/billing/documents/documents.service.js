// Documentos de cobro, etapa 1: la cuenta de cobro (docs/specs/SPEC_COBRO.md, DESGLOSE_COBRO_ETAPA1.md).
// Workflow: (venta despachada) → ISSUED → CANCELLED. Las reglas puras están en documentsTerms.js; el PDF,
// en chargeAccountPdf.js.
//
// Orden de bloqueo (ADR-0004): emitir bloquea VENTA → PARAMETRO (el primer número de la cuenta de cobro),
// que serializa las emisiones y con ellas el consecutivo (INV-B2); anular bloquea DOCUMENTO_COBRO.
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { ISSUER_SETTING_KEYS, parseSettingValue, SETTINGS, settingByKey } from "../../../common/constants/settings.constants.js";
import { REASON_SCOPES, reasonsOfScope, transitionReasonById } from "../../../common/constants/transitionReasons.constants.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, writeAudit } from "../../../common/services/audit.service.js";
import { dateRangeFilter, filtersWhere, idFilter, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { moneyText } from "../../../common/utils/money.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { findDocumentImages } from "../../app/settings/companyImages.js";
import { dateText, saleNumber, STATES as SALE_STATES, todayText, toDateValue } from "../../sales/sales/salesTerms.js";
import {
  ACTION_NAMES,
  addDaysText,
  assertTransition,
  customerSnapshot,
  DOCUMENT_TYPES,
  documentNumber,
  historyRow,
  lineDescription,
  MESSAGES,
  nextNumber,
  parseDocumentNumber,
  STATE_NAMES,
} from "./documentsTerms.js";
import { renderChargeAccountPdf } from "./chargeAccountPdf.js";

const FIRST_NUMBER = SETTINGS.CHARGE_ACCOUNT_FIRST_NUMBER;
const TERM_DAYS = SETTINGS.PAYMENT_TERM_DAYS;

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
});

const toDto = (row) => ({
  bdoId: row.bdo_id,
  type: row.bdo_type,
  number: row.bdo_number,
  numberText: documentNumber(row.bdo_type, row.bdo_number),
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

/** Filtros del listado; `state` es la pestaña del workflow. */
export const documentListQuery = ({ sortField, sortOrder, number, cusId, dateFrom, dateTo, state }) => {
  const parsed = number ? parseDocumentNumber(number) : null;
  const where = filtersWhere({ sta_id: { not: DELETED_STATUS }, bdo_type: DOCUMENT_TYPES.CHARGE_ACCOUNT }, [
    number ? { bdo_number: parsed ?? 0 } : null,
    idFilter("cus_id", cusId),
    dateRangeFilter("bdo_issue_date", dateFrom, dateTo),
  ]);
  return {
    where,
    whereWithState: state ? { AND: [where, { bdo_state: state }] } : where,
    orderBy: resolveOrderBy(DOCUMENT_SORT_FIELDS, sortField, sortOrder ?? -1, "number"),
  };
};

const countByState = async (where) => {
  const groups = await prisma.tbl_billing_documents.groupBy({ by: ["bdo_state"], where, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.bdo_state, g._count._all]));
};

export const paginationDocuments = async ({ first, rows, page, limit, ...filters }) => {
  const { where, whereWithState, orderBy } = documentListQuery(filters);
  const [result, stateCounts] = await Promise.all([
    paginate(prisma.tbl_billing_documents, { where: whereWithState, select: LIST_SELECT, orderBy }, { first, rows, page, limit }),
    countByState(where),
  ]);
  return { ...result, results: result.results.map(toDto), stateCounts };
};

const DETAIL_INCLUDE = Object.freeze({
  tbl_billing_document_lines: { orderBy: { bdl_order: "asc" } },
  tbl_billing_document_history: { orderBy: { bdh_create_at: "asc" }, include: { tbl_users: USER_NAME_SELECT } },
});

const lineDto = (l) => ({
  bdlId: l.bdl_id,
  order: l.bdl_order,
  prdId: l.prd_id,
  lotId: l.lot_id,
  itemCode: l.bdl_item_code,
  name: l.bdl_name,
  description: l.bdl_description,
  quantity: l.bdl_quantity,
  unitPrice: moneyText(l.bdl_unit_price),
  subtotal: moneyText(l.bdl_subtotal),
  vat: moneyText(l.bdl_vat),
  total: moneyText(l.bdl_total),
});

const detailDto = (row) => ({
  ...toDto(row),
  subtotal: moneyText(row.bdo_subtotal),
  vat: moneyText(row.bdo_vat),
  customer: row.bdo_customer_snapshot,
  issuer: row.bdo_issuer_snapshot,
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
});

const findDocument = async (bdoId) => {
  const row = await prisma.tbl_billing_documents.findFirst({ where: { bdo_id: bdoId, sta_id: { not: DELETED_STATUS } }, include: DETAIL_INCLUDE });
  if (!row) throw notFound(MESSAGES.notFound);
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

export const getCancelReasons = () => reasonsOfScope(REASON_SCOPES.CHARGE_ACCOUNT_CANCEL).map((r) => ({ trrId: r.id, name: r.name, requiresObservation: r.requiresObservation }));

// — PDF —

const pdfFileName = (row) => {
  const customer = String(row.bdo_customer_snapshot?.businessName ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 .-]/g, "")
    .trim()
    .slice(0, 60);
  const suffix = customer ? ` - ${customer}` : "";
  return `CUENTA DE COBRO N.${row.bdo_number}${suffix}.pdf`;
};

/** El PDF de la cuenta de cobro, con el diseño de la muestra (ANALISIS_CUENTA_COBRO). */
export const getDocumentPdf = async (bdoId) => {
  const row = await findDocument(bdoId);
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
    const document = await prisma.tbl_billing_documents.findUnique({ where: { bdo_id: row.bdo_id }, select: { bdo_type: true, bdo_number: true, sal_id: true } });
    return {
      message: row.bdh_action === "issue" ? MESSAGES.issued : MESSAGES.cancelled,
      bdoId: row.bdo_id,
      number: document?.bdo_number ?? null,
      numberText: document ? documentNumber(document.bdo_type, document.bdo_number) : null,
      salId: document?.sal_id ?? null,
      state: row.bdh_to_state,
    };
  },
};

/** Datos de la empresa al emitir (INV-B3), leídos bajo el bloqueo; falta uno obligatorio → 400. */
const issuerSnapshot = async (tx) => {
  const keys = [...ISSUER_SETTING_KEYS, TERM_DAYS.key, FIRST_NUMBER.key];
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
          tbl_laboratories: { select: { lab_name: true } },
          tbl_brands: { select: { bra_name: true } },
        },
      },
      tbl_inventory_lots: { select: { lot_number: true, lot_expiry_date: true } },
    },
  },
});

/** Las líneas de la venta, copiadas tal cual para imprimir (SPEC_COBRO: la cuenta copia la venta). */
const linesFromSale = (saleLines) =>
  saleLines.map((line, i) => {
    const product = line.tbl_products;
    const lot = line.tbl_inventory_lots;
    return {
      bdl_order: i + 1,
      sll_id: line.sll_id,
      prd_id: line.prd_id,
      lot_id: line.lot_id,
      bdl_item_code: product.prd_code,
      bdl_name: product.prd_name,
      bdl_description: lineDescription({
        laboratory: product.tbl_laboratories?.lab_name,
        brand: product.tbl_brands?.bra_name,
        lotNumber: lot?.lot_number,
        expiryDate: lot?.lot_expiry_date,
        tracksExpiry: product.prd_tracks_expiry,
        sanitaryRegistration: product.prd_sanitary_registration,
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

/** Anular: la venta queda libre para emitir otra cuenta (número nuevo); esta conserva el suyo (P8). */
export const cancelDocument = async ({ bdoId, trrId, observation, ctx, idempotencyKey }) => {
  const reason = transitionReasonById(trrId);
  if (!reason || reason.scope !== REASON_SCOPES.CHARGE_ACCOUNT_CANCEL) throw httpError(400, MESSAGES.reasonRequired);
  if (reason.requiresObservation && !observation) throw httpError(400, MESSAGES.observationRequired);

  return runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { bdoId, action: "cancel", trrId, observation: observation || null },
    execute: (idempotencyData) =>
      withLockedTransaction({ DOCUMENTO_COBRO: bdoId }, async (tx) => {
        const row = await tx.tbl_billing_documents.findUnique({ where: { bdo_id: bdoId }, select: { bdo_id: true, bdo_type: true, bdo_number: true, bdo_state: true, sta_id: true } });
        if (!row || row.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
        const rule = assertTransition("cancel", row.bdo_state);
        await tx.tbl_billing_documents.update({ where: { bdo_id: bdoId }, data: { bdo_state: rule.to, bdo_update_by: ctx.useId } });
        await tx.tbl_billing_document_history.create({
          data: { ...historyRow({ bdoId, action: "cancel", from: row.bdo_state, ctx, trrId: reason.id, observation }), ...idempotencyData },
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
        return { message: MESSAGES.cancelled, bdoId, number: row.bdo_number, numberText: documentNumber(row.bdo_type, row.bdo_number), state: rule.to };
      }),
  });
};
