// Devoluciones del tablero (docs/specs/SPEC_TABLERO.md, fase 2, decisión 16): líneas con venta de las
// notas crédito emitidas, por fecha de emisión de la nota. Solo lectura; sumas en MySQL con $queryRaw
// de plantilla (DEC-001) y piezas dinámicas de listas blancas.
import { Prisma } from "@prisma/client";
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { moneyText, sumMoney, toMoney } from "../../../common/utils/money.utils.js";
import { paginate } from "../../../common/utils/pagination.utils.js";
import { CREDIT_KINDS, DOCUMENT_TYPES, documentNumber, STATES as DOCUMENT_STATES } from "../../billing/documents/documentsTerms.js";
import { saleNumber } from "../../sales/sales/salesTerms.js";
import { dateText, intOf, METRICS, RANKING_LIMIT, resolvePeriod, RETURN_DIMENSIONS } from "./dashboardTerms.js";

const NO_REASON = "Sin motivo";

const RETURN_AMOUNTS = Prisma.sql`
  SUM(bl.bdl_subtotal) AS net_value,
  SUM(bl.bdl_quantity) AS net_units,
  COUNT(DISTINCT d.bdo_id) AS notes_count`;

const whenId = (column, value) => (value ? Prisma.sql`AND ${column} = ${value}` : Prisma.empty);
const BY_PRODUCT = Prisma.sql`bl.prd_id`;
const BY_CUSTOMER = Prisma.sql`d.cus_id`;
const BY_REASON = Prisma.sql`d.trr_id`;

/** FROM y WHERE de las líneas devueltas en el periodo (decisión 16). */
const returnLinesFrom = ({ from, to, prdId, cusId, trrId }) => Prisma.sql`
    FROM tbl_billing_document_lines bl
    JOIN tbl_billing_documents d ON d.bdo_id = bl.bdo_id
    JOIN tbl_products p ON p.prd_id = bl.prd_id
    JOIN tbl_customers c ON c.cus_id = d.cus_id
    LEFT JOIN tbl_transition_reasons tr ON tr.trr_id = d.trr_id
    WHERE d.bdo_type = ${DOCUMENT_TYPES.CREDIT_NOTE} AND d.bdo_state = ${DOCUMENT_STATES.ISSUED} AND d.sta_id <> ${DELETED_STATUS}
      AND bl.sll_id IS NOT NULL
      AND d.bdo_issue_date BETWEEN ${from} AND ${to}
      ${whenId(BY_PRODUCT, prdId)}
      ${whenId(BY_CUSTOMER, cusId)}
      ${whenId(BY_REASON, trrId)}`;

const RETURN_GROUPS = Object.freeze({
  [RETURN_DIMENSIONS.PRODUCT]: Prisma.sql`p.prd_id AS id, p.prd_code AS code, p.prd_name AS name`,
  [RETURN_DIMENSIONS.REASON]: Prisma.sql`tr.trr_id AS id, NULL AS code, tr.trr_name AS name`,
  [RETURN_DIMENSIONS.CUSTOMER]: Prisma.sql`c.cus_id AS id, c.cus_document_number AS code, c.cus_check_digit AS check_digit, c.cus_business_name AS name`,
});
const RETURN_KEYS = Object.freeze({
  [RETURN_DIMENSIONS.PRODUCT]: Prisma.sql`p.prd_id, p.prd_code, p.prd_name`,
  [RETURN_DIMENSIONS.REASON]: Prisma.sql`tr.trr_id, tr.trr_name`,
  [RETURN_DIMENSIONS.CUSTOMER]: Prisma.sql`c.cus_id, c.cus_document_number, c.cus_check_digit, c.cus_business_name`,
});
const METRIC_ORDER = Object.freeze({
  [METRICS.VALUE]: Prisma.sql`net_value DESC, net_units DESC`,
  [METRICS.UNITS]: Prisma.sql`net_units DESC, net_value DESC`,
});

const amountsOf = (row) => ({ value: moneyText(row?.net_value ?? 0), units: intOf(row?.net_units), notesCount: intOf(row?.notes_count) });

const totals = async (filters) => {
  const [row] = await prisma.$queryRaw`SELECT ${RETURN_AMOUNTS} ${returnLinesFrom(filters)}`;
  return row;
};

/** Lo devuelto en el periodo: valor sin IVA, unidades y número de notas. */
export const getReturnsSummary = async ({ from, to }) => {
  const period = resolvePeriod({ from, to });
  return { ...period, ...amountsOf(await totals(period)) };
};

/** Lo más devuelto por producto, motivo o cliente, con el total y lo que queda en "otros". */
export const getReturnsRanking = async ({ from, to, dimension, metric = METRICS.VALUE, limit = RANKING_LIMIT.default }) => {
  const filters = resolvePeriod({ from, to });
  const [rows, totalRow] = await Promise.all([
    prisma.$queryRaw`
      SELECT ${RETURN_GROUPS[dimension]}, ${RETURN_AMOUNTS}
      ${returnLinesFrom(filters)}
      GROUP BY ${RETURN_KEYS[dimension]}
      ORDER BY ${METRIC_ORDER[metric]}, id
      LIMIT ${limit}`,
    totals(filters),
  ]);
  const items = rows.map((row) => {
    const code = dimension === RETURN_DIMENSIONS.CUSTOMER ? formatDocument(row.code, row.check_digit) : (row.code ?? null);
    return { id: row.id ?? null, code, name: row.name ?? NO_REASON, ...amountsOf(row) };
  });
  const total = amountsOf(totalRow);
  const shownValue = sumMoney(items.map((item) => item.value));
  const shownUnits = items.reduce((acc, item) => acc + item.units, 0);
  return {
    items,
    total: { value: total.value, units: total.units, notesCount: total.notesCount },
    others: { value: moneyText(toMoney(total.value).minus(shownValue)), units: total.units - shownUnits },
  };
};

const NOTE_SELECT = Object.freeze({
  bdo_id: true,
  bdo_number: true,
  bdo_issue_date: true,
  sal_id: true,
  tbl_customers: { select: { cus_business_name: true } },
  tbl_transition_reasons: { select: { trr_name: true } },
});

/** Las notas crédito con devolución de las que sale una cifra, las más recientes primero. */
export const paginationReturns = async ({ from, to, prdId, cusId, trrId, first, rows }) => {
  const period = resolvePeriod({ from, to });
  const where = {
    bdo_type: DOCUMENT_TYPES.CREDIT_NOTE,
    bdo_credit_kind: CREDIT_KINDS.RETURN,
    bdo_state: DOCUMENT_STATES.ISSUED,
    sta_id: { not: DELETED_STATUS },
    bdo_issue_date: { gte: new Date(`${period.from}T00:00:00.000Z`), lte: new Date(`${period.to}T00:00:00.000Z`) },
    ...(cusId ? { cus_id: cusId } : {}),
    ...(trrId ? { trr_id: trrId } : {}),
    ...(prdId ? { tbl_billing_document_lines: { some: { prd_id: prdId, sll_id: { not: null } } } } : {}),
  };
  const page = await paginate(prisma.tbl_billing_documents, { where, select: NOTE_SELECT, orderBy: [{ bdo_issue_date: "desc" }, { bdo_id: "desc" }] }, { first, rows });
  const ids = page.results.map((note) => note.bdo_id);
  const amounts = ids.length
    ? await prisma.$queryRaw`
        SELECT d.bdo_id, SUM(bl.bdl_subtotal) AS net_value, SUM(bl.bdl_quantity) AS net_units
        ${returnLinesFrom({ ...period, prdId, cusId, trrId })} AND d.bdo_id IN (${Prisma.join(ids)})
        GROUP BY d.bdo_id`
    : [];
  const byNote = new Map(amounts.map((row) => [row.bdo_id, row]));
  return {
    ...page,
    results: page.results.map((note) => {
      const net = byNote.get(note.bdo_id);
      return {
        bdoId: note.bdo_id,
        number: documentNumber(DOCUMENT_TYPES.CREDIT_NOTE, note.bdo_number),
        date: dateText(note.bdo_issue_date),
        salId: note.sal_id,
        saleNumber: note.sal_id ? saleNumber(note.sal_id) : null,
        customerName: note.tbl_customers?.cus_business_name ?? null,
        reasonName: note.tbl_transition_reasons?.trr_name ?? null,
        value: moneyText(net?.net_value ?? 0),
        units: intOf(net?.net_units),
      };
    }),
  };
};
