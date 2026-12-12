// Tablero de ventas del inicio (docs/specs/SPEC_TABLERO.md): consultas de solo lectura. Las sumas se
// hacen en MySQL con $queryRaw de plantilla (DEC-001): los valores van como parámetros y las piezas
// dinámicas (columna de agrupación y de orden) salen de listas blancas de este archivo, nunca de la
// petición. Las reglas puras viven en dashboardTerms.js.
import { Prisma } from "@prisma/client";
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { moneyText } from "../../../common/utils/money.utils.js";
import { paginate } from "../../../common/utils/pagination.utils.js";
import { DOCUMENT_TYPES, STATES as DOCUMENT_STATES } from "../../billing/documents/documentsTerms.js";
import { saleNumber, STATES as SALE_STATES, todayText } from "../../sales/sales/salesTerms.js";
import {
  addDays,
  comparisonOf,
  dailySeries,
  dateText,
  daysOf,
  daysSince,
  DIMENSIONS,
  INACTIVE_DAYS,
  intOf,
  METRICS,
  NO_GROUP_NAMES,
  monthlySeries,
  monthsBetween,
  previousPeriod,
  rankingOf,
  RANKING_LIMIT,
  resolvePeriod,
  summaryOf,
  topProductByMonth,
} from "./dashboardTerms.js";

// — Fragmentos SQL fijos —

/** Lo devuelto en notas crédito emitidas, por línea de venta (decisión 2). */
const RETURNS_JOIN = Prisma.sql`
  LEFT JOIN (
    SELECT bl.sll_id, SUM(bl.bdl_quantity) AS qty, SUM(bl.bdl_subtotal) AS amount
    FROM tbl_billing_document_lines bl
    JOIN tbl_billing_documents d ON d.bdo_id = bl.bdo_id
    WHERE d.bdo_type = ${DOCUMENT_TYPES.CREDIT_NOTE} AND d.bdo_state = ${DOCUMENT_STATES.ISSUED} AND bl.sll_id IS NOT NULL
    GROUP BY bl.sll_id
  ) r ON r.sll_id = l.sll_id`;

const NET_UNITS = Prisma.sql`(l.sll_quantity - COALESCE(r.qty, 0))`;
const NET_VALUE = Prisma.sql`(l.sll_subtotal - COALESCE(r.amount, 0))`;

/** Cifras netas de un grupo de líneas (decisiones 2 y 4). */
const AMOUNTS = Prisma.sql`
  SUM(${NET_VALUE}) AS net_value,
  SUM(${NET_UNITS}) AS net_units,
  COUNT(DISTINCT s.sal_id) AS sales_count,
  SUM(CASE WHEN l.sll_unit_cost IS NULL THEN NULL ELSE ${NET_UNITS} * l.sll_unit_cost END) AS net_cost,
  SUM(CASE WHEN l.sll_unit_cost IS NULL THEN 0 ELSE ${NET_VALUE} END) AS costed_value`;

const MONTH = Prisma.sql`DATE_FORMAT(s.sal_date, '%Y-%m')`;

/** Marca y laboratorio de la línea: los del lote y, sin dato, los del producto (decisión 13). */
const BRAND_ID = Prisma.sql`COALESCE(lt.bra_id, p.bra_id)`;
const LABORATORY_ID = Prisma.sql`COALESCE(lt.lab_id, p.lab_id)`;

/** Agrupación del ranking: lista blanca por dimensión. */
const RANKING_GROUPS = Object.freeze({
  [DIMENSIONS.PRODUCT]: Prisma.sql`p.prd_id AS id, p.prd_code AS code, p.prd_name AS name`,
  [DIMENSIONS.CUSTOMER]: Prisma.sql`c.cus_id AS id, c.cus_document_number AS code, c.cus_check_digit AS check_digit, c.cus_business_name AS name`,
  [DIMENSIONS.CATEGORY]: Prisma.sql`cat.cat_id AS id, NULL AS code, cat.cat_name AS name`,
  [DIMENSIONS.BRAND]: Prisma.sql`b.bra_id AS id, NULL AS code, b.bra_name AS name`,
  [DIMENSIONS.LABORATORY]: Prisma.sql`lb.lab_id AS id, NULL AS code, lb.lab_name AS name`,
  [DIMENSIONS.MUNICIPALITY]: Prisma.sql`m.mun_id AS id, dp.dep_name AS code, m.mun_name AS name`,
});
const RANKING_KEYS = Object.freeze({
  [DIMENSIONS.PRODUCT]: Prisma.sql`p.prd_id, p.prd_code, p.prd_name`,
  [DIMENSIONS.CUSTOMER]: Prisma.sql`c.cus_id, c.cus_document_number, c.cus_check_digit, c.cus_business_name`,
  [DIMENSIONS.CATEGORY]: Prisma.sql`cat.cat_id, cat.cat_name`,
  [DIMENSIONS.BRAND]: Prisma.sql`b.bra_id, b.bra_name`,
  [DIMENSIONS.LABORATORY]: Prisma.sql`lb.lab_id, lb.lab_name`,
  [DIMENSIONS.MUNICIPALITY]: Prisma.sql`m.mun_id, dp.dep_name, m.mun_name`,
});
/** Columna del id de cada dimensión, para traer el periodo anterior de los renglones mostrados. */
const RANKING_ID_COLUMNS = Object.freeze({
  [DIMENSIONS.PRODUCT]: Prisma.sql`p.prd_id`,
  [DIMENSIONS.CUSTOMER]: Prisma.sql`c.cus_id`,
  [DIMENSIONS.CATEGORY]: Prisma.sql`cat.cat_id`,
  [DIMENSIONS.BRAND]: BRAND_ID,
  [DIMENSIONS.LABORATORY]: LABORATORY_ID,
  [DIMENSIONS.MUNICIPALITY]: Prisma.sql`m.mun_id`,
});
/** Orden del ranking: lista blanca por métrica. */
const METRIC_ORDER = Object.freeze({
  [METRICS.VALUE]: Prisma.sql`net_value DESC, net_units DESC`,
  [METRICS.UNITS]: Prisma.sql`net_units DESC, net_value DESC`,
});

/** Condición opcional: `AND <columna> = valor`, o nada sin valor. */
const whenId = (column, value) => (value ? Prisma.sql`AND ${column} = ${value}` : Prisma.empty);
const FILTER_COLUMNS = Object.freeze({
  prdId: Prisma.sql`l.prd_id`,
  cusId: Prisma.sql`s.cus_id`,
  catId: Prisma.sql`p.cat_id`,
  braId: BRAND_ID,
  labId: LABORATORY_ID,
  munId: Prisma.sql`a.mun_id`,
});
/** Las condiciones de los filtros que vienen. */
const filtersWhere = (ids) => Prisma.join(Object.entries(FILTER_COLUMNS).map(([key, column]) => whenId(column, ids[key])), " ");

/**
 * FROM y WHERE de las líneas netas de ventas despachadas en el periodo, con filtros opcionales de
 * producto, cliente y grupo (decisión 15). Lote, marca y laboratorio van con LEFT JOIN: una línea sin
 * lote o un producto sin marca siguen contando.
 */
const linesFrom = ({ from, to, ...ids }) => Prisma.sql`
    FROM tbl_sale_lines l
    JOIN tbl_sales s ON s.sal_id = l.sal_id
    JOIN tbl_products p ON p.prd_id = l.prd_id
    JOIN tbl_customers c ON c.cus_id = s.cus_id
    JOIN tbl_categories cat ON cat.cat_id = p.cat_id
    JOIN tbl_customer_addresses a ON a.cad_id = s.cad_id
    JOIN tbl_municipalities m ON m.mun_id = a.mun_id
    JOIN tbl_departments dp ON dp.dep_id = m.dep_id
    LEFT JOIN tbl_inventory_lots lt ON lt.lot_id = l.lot_id
    LEFT JOIN tbl_brands b ON b.bra_id = ${BRAND_ID}
    LEFT JOIN tbl_laboratories lb ON lb.lab_id = ${LABORATORY_ID}
    ${RETURNS_JOIN}
    WHERE s.sal_state = ${SALE_STATES.DISPATCHED} AND s.sta_id <> ${DELETED_STATUS}
      AND s.sal_date BETWEEN ${from} AND ${to}
      ${filtersWhere(ids)}`;

const totals = async (filters) => {
  const [row] = await prisma.$queryRaw`SELECT ${AMOUNTS} ${linesFrom(filters)}`;
  return row;
};

// — Consultas —

/** Indicadores del periodo frente al anterior de igual duración (alcance 1). */
export const getSummary = async ({ from, to, canSeeCost }) => {
  const current = resolvePeriod({ from, to });
  const previous = previousPeriod(current);
  const [currentRow, previousRow] = await Promise.all([totals(current), totals(previous)]);
  return summaryOf({ current, previous, currentRow, previousRow, canSeeCost });
};

/** Ventas por mes, con el producto más vendido de cada mes (alcance 2 y 5). */
export const getMonthly = async ({ from, to, metric = METRICS.VALUE, canSeeCost, ...ids }) => {
  const period = resolvePeriod({ from, to });
  const filters = { ...period, ...ids };
  const [rows, productRows] = await Promise.all([
    prisma.$queryRaw`SELECT ${MONTH} AS month, ${AMOUNTS} ${linesFrom(filters)} GROUP BY month`,
    prisma.$queryRaw`
      SELECT ${MONTH} AS month, p.prd_id, p.prd_code, p.prd_name, SUM(${NET_VALUE}) AS net_value, SUM(${NET_UNITS}) AS net_units
      ${linesFrom(filters)}
      GROUP BY month, p.prd_id, p.prd_code, p.prd_name`,
  ]);
  const months = monthlySeries({ months: monthsBetween(period.from, period.to), rows, tops: topProductByMonth(productRows, metric), canSeeCost });
  return { months, canSeeCost };
};

/**
 * Lo que tuvieron en el periodo anterior los renglones mostrados, y el total del filtro en ese periodo
 * (tarjetas de tendencia del inicio).
 */
const previousOf = async ({ dimension, items, filters }) => {
  const ids = items.map((item) => item.id).filter((id) => id !== null);
  const column = RANKING_ID_COLUMNS[dimension];
  const [rows, totalRow] = await Promise.all([
    ids.length
      ? prisma.$queryRaw`
          SELECT ${column} AS id, SUM(${NET_VALUE}) AS net_value, SUM(${NET_UNITS}) AS net_units
          ${linesFrom(filters)} AND ${column} IN (${Prisma.join(ids)})
          GROUP BY ${column}`
      : [],
    totals(filters),
  ]);
  return { rows, totalRow };
};

/**
 * Los productos o clientes que más venden (alcance 3 y 4), con filtros de producto, cliente y mes. Con
 * `compare`, cada renglón trae además su cifra del periodo anterior de igual duración y su tendencia.
 */
export const getRanking = async ({ from, to, month, dimension, metric = METRICS.VALUE, limit = RANKING_LIMIT.default, compare = false, canSeeCost, ...ids }) => {
  const period = resolvePeriod({ from, to, month });
  const filters = { ...period, ...ids };
  const [rows, totalRow] = await Promise.all([
    prisma.$queryRaw`
      SELECT ${RANKING_GROUPS[dimension]}, ${AMOUNTS}
      ${linesFrom(filters)}
      GROUP BY ${RANKING_KEYS[dimension]}
      HAVING net_units > 0 OR net_value > 0
      ORDER BY ${METRIC_ORDER[metric]}, id
      LIMIT ${limit}`,
    totals(filters),
  ]);
  const named = rows.map((row) => {
    if (dimension === DIMENSIONS.CUSTOMER) return { ...row, code: formatDocument(row.code, row.check_digit) };
    return row.id === null ? { ...row, name: NO_GROUP_NAMES[dimension] } : row;
  });
  const ranking = rankingOf({ rows: named, totalRow, canSeeCost });
  if (!compare) return ranking;
  const previous = previousPeriod(period);
  const { rows: previousRows, totalRow: previousTotalRow } = await previousOf({ dimension, items: ranking.items, filters: { ...previous, ...ids } });
  return comparisonOf({ ranking, previous, previousRows, previousTotalRow, metric });
};

/**
 * Pestaña General (DESGLOSE_TABLERO_TABS, tarea 2): las ventas de cada día del periodo y la venta
 * individual de mayor valor neto (empate: la más reciente).
 */
export const getGeneral = async ({ from, to }) => {
  const period = resolvePeriod({ from, to });
  const [rows, [largest]] = await Promise.all([
    prisma.$queryRaw`
      SELECT DATE_FORMAT(s.sal_date, '%Y-%m-%d') AS day, SUM(${NET_VALUE}) AS net_value, SUM(${NET_UNITS}) AS net_units, COUNT(DISTINCT s.sal_id) AS sales_count
      ${linesFrom(period)}
      GROUP BY day`,
    prisma.$queryRaw`
      SELECT s.sal_id, DATE_FORMAT(s.sal_date, '%Y-%m-%d') AS day, c.cus_business_name AS customer_name, SUM(${NET_VALUE}) AS net_value
      ${linesFrom(period)}
      GROUP BY s.sal_id, day, c.cus_business_name
      HAVING net_value > 0
      ORDER BY net_value DESC, day DESC, s.sal_id DESC
      LIMIT 1`,
  ]);
  const largestSale = largest
    ? { salId: largest.sal_id, number: saleNumber(largest.sal_id), date: largest.day, customerName: largest.customer_name, value: moneyText(largest.net_value) }
    : null;
  return { ...period, days: dailySeries({ days: daysOf(period.from, period.to), rows }), largestSale };
};

/** Ventas con alguna línea que deja pasar los filtros. */
const saleIdsOf = async (filters) => {
  const rows = await prisma.$queryRaw`SELECT DISTINCT s.sal_id ${linesFrom(filters)}`;
  return rows.map((row) => row.sal_id);
};

const SALE_SELECT = Object.freeze({
  sal_id: true,
  sal_date: true,
  sal_total: true,
  tbl_customers: { select: { cus_business_name: true } },
});

/** Las ventas de las que sale una cifra (último nivel del drill-down), las más recientes primero. */
export const paginationSales = async ({ from, to, month, prdId, cusId, catId, braId, labId, munId, first, rows }) => {
  const period = resolvePeriod({ from, to, month });
  const groups = { catId, braId, labId, munId };
  const hasGroup = Object.values(groups).some(Boolean);
  const where = {
    sal_state: SALE_STATES.DISPATCHED,
    sta_id: { not: DELETED_STATUS },
    sal_date: { gte: new Date(`${period.from}T00:00:00.000Z`), lte: new Date(`${period.to}T00:00:00.000Z`) },
    ...(cusId ? { cus_id: cusId } : {}),
    ...(prdId ? { tbl_sale_lines: { some: { prd_id: prdId } } } : {}),
    // Con un grupo, solo las ventas con alguna línea del grupo (decisión 15): la lista la arma SQL.
    ...(hasGroup ? { sal_id: { in: await saleIdsOf({ ...period, prdId, cusId, ...groups }) } } : {}),
  };
  const page = await paginate(prisma.tbl_sales, { where, select: SALE_SELECT, orderBy: [{ sal_date: "desc" }, { sal_id: "desc" }] }, { first, rows });
  const ids = page.results.map((sale) => sale.sal_id);
  const amounts = ids.length
    ? await prisma.$queryRaw`
        SELECT s.sal_id, SUM(${NET_VALUE}) AS net_value, SUM(${NET_UNITS}) AS net_units
        ${linesFrom({ ...period, prdId, cusId, ...groups })} AND s.sal_id IN (${Prisma.join(ids)})
        GROUP BY s.sal_id`
    : [];
  const bySale = new Map(amounts.map((row) => [row.sal_id, row]));
  return {
    ...page,
    results: page.results.map((sale) => {
      const net = bySale.get(sale.sal_id);
      return {
        salId: sale.sal_id,
        number: saleNumber(sale.sal_id),
        date: dateText(sale.sal_date),
        customerName: sale.tbl_customers?.cus_business_name ?? null,
        total: moneyText(sale.sal_total),
        value: moneyText(net?.net_value ?? 0),
        units: intOf(net?.net_units),
      };
    }),
  };
};

const CUSTOMER_SELECT = Object.freeze({ cus_id: true, cus_business_name: true, cus_document_number: true, cus_check_digit: true });

/** Clientes con ventas despachadas y ninguna en los últimos `days` días (decisión 9), por nombre. */
export const paginationInactiveCustomers = async ({ days = INACTIVE_DAYS.default, first, rows, today = todayText() }) => {
  const dispatched = { sal_state: SALE_STATES.DISPATCHED, sta_id: { not: DELETED_STATUS } };
  const cutoff = new Date(`${addDays(today, -days + 1)}T00:00:00.000Z`);
  const where = {
    sta_id: { not: DELETED_STATUS },
    tbl_sales: { some: dispatched, none: { ...dispatched, sal_date: { gte: cutoff } } },
  };
  const page = await paginate(prisma.tbl_customers, { where, select: CUSTOMER_SELECT, orderBy: [{ cus_business_name: "asc" }, { cus_id: "asc" }] }, { first, rows });
  const ids = page.results.map((customer) => customer.cus_id);
  const groups = ids.length
    ? await prisma.tbl_sales.groupBy({ by: ["cus_id"], where: { ...dispatched, cus_id: { in: ids } }, _max: { sal_date: true }, _count: { _all: true } })
    : [];
  const byCustomer = new Map(groups.map((group) => [group.cus_id, group]));
  return {
    ...page,
    results: page.results.map((customer) => {
      const group = byCustomer.get(customer.cus_id);
      const lastSaleDate = dateText(group?._max?.sal_date ?? null);
      return {
        cusId: customer.cus_id,
        name: customer.cus_business_name,
        document: formatDocument(customer.cus_document_number, customer.cus_check_digit),
        lastSaleDate,
        daysWithoutSale: daysSince(lastSaleDate, today),
        salesCount: group?._count?._all ?? 0,
      };
    }),
  };
};
