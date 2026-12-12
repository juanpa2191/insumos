// Compras por proveedor del tablero (docs/specs/SPEC_TABLERO.md, fase 2, decisión 21): compras
// confirmadas no eliminadas por día de confirmación (DESGLOSE_TABLERO_TABS, tarea 1: `pur_invoice_date`
// es la fecha de pago desde la migración 0043), valor sin IVA. Solo lectura; sumas en MySQL con
// $queryRaw de plantilla (DEC-001) y el orden de una lista blanca.
import { Prisma } from "@prisma/client";
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { moneyText, sumMoney, toMoney } from "../../../common/utils/money.utils.js";
import { paginate } from "../../../common/utils/pagination.utils.js";
import { purchaseNumber, STATES as PURCHASE_STATES } from "../../purchasing/purchases/purchasesTerms.js";
import { dateText, intOf, METRICS, RANKING_LIMIT, resolvePeriod } from "./dashboardTerms.js";

const PURCHASE_AMOUNTS = Prisma.sql`
  SUM(pu.pur_subtotal) AS net_value,
  SUM(COALESCE(q.units, 0)) AS net_units,
  COUNT(*) AS purchases_count`;

const METRIC_ORDER = Object.freeze({
  [METRICS.VALUE]: Prisma.sql`net_value DESC, net_units DESC`,
  [METRICS.UNITS]: Prisma.sql`net_units DESC, net_value DESC`,
});

/** Compras confirmadas del periodo, con las unidades de sus líneas (una fila por compra). */
const purchasesFrom = ({ from, to }) => Prisma.sql`
    FROM tbl_purchases pu
    JOIN tbl_suppliers su ON su.sup_id = pu.sup_id
    LEFT JOIN (SELECT pur_id, SUM(pul_quantity) AS units FROM tbl_purchase_lines GROUP BY pur_id) q ON q.pur_id = pu.pur_id
    WHERE pu.pur_state = ${PURCHASE_STATES.CONFIRMED} AND pu.sta_id <> ${DELETED_STATUS}
      AND DATE(pu.pur_confirmed_at) BETWEEN ${from} AND ${to}`;

const amountsOf = (row) => ({ value: moneyText(row?.net_value ?? 0), units: intOf(row?.net_units), purchasesCount: intOf(row?.purchases_count) });

/** Los proveedores a los que más se compró, con el total y lo que queda en "otros". */
export const getPurchasesRanking = async ({ from, to, metric = METRICS.VALUE, limit = RANKING_LIMIT.default }) => {
  const period = resolvePeriod({ from, to });
  const [rows, [totalRow]] = await Promise.all([
    prisma.$queryRaw`
      SELECT su.sup_id AS id, su.sup_document_number AS code, su.sup_check_digit AS check_digit, su.sup_business_name AS name, ${PURCHASE_AMOUNTS}
      ${purchasesFrom(period)}
      GROUP BY su.sup_id, su.sup_document_number, su.sup_check_digit, su.sup_business_name
      ORDER BY ${METRIC_ORDER[metric]}, id
      LIMIT ${limit}`,
    prisma.$queryRaw`SELECT ${PURCHASE_AMOUNTS} ${purchasesFrom(period)}`,
  ]);
  const items = rows.map((row) => ({ id: row.id, code: formatDocument(row.code, row.check_digit), name: row.name, ...amountsOf(row) }));
  const total = amountsOf(totalRow);
  return {
    ...period,
    items,
    total,
    others: {
      value: moneyText(toMoney(total.value).minus(sumMoney(items.map((item) => item.value)))),
      units: total.units - items.reduce((acc, item) => acc + item.units, 0),
    },
  };
};

/**
 * Compras del periodo para la pestaña General (DESGLOSE_TABLERO_TABS, tarea 3): cuántas, su valor sin
 * IVA y la de mayor valor (empate: la confirmada más tarde).
 */
export const getPurchasesSummary = async ({ from, to }) => {
  const period = resolvePeriod({ from, to });
  const [[totalRow], [largest]] = await Promise.all([
    prisma.$queryRaw`SELECT ${PURCHASE_AMOUNTS} ${purchasesFrom(period)}`,
    prisma.$queryRaw`
      SELECT pu.pur_id, pu.pur_invoice_number, pu.pur_subtotal, DATE_FORMAT(pu.pur_confirmed_at, '%Y-%m-%d') AS day, su.sup_business_name AS supplier_name
      ${purchasesFrom(period)}
      ORDER BY pu.pur_subtotal DESC, pu.pur_confirmed_at DESC, pu.pur_id DESC
      LIMIT 1`,
  ]);
  const total = amountsOf(totalRow);
  const largestPurchase = largest
    ? {
        purId: largest.pur_id,
        number: purchaseNumber(largest.pur_id),
        invoiceNumber: largest.pur_invoice_number,
        supplierName: largest.supplier_name,
        date: largest.day,
        subtotal: moneyText(largest.pur_subtotal),
      }
    : null;
  return { ...period, purchasesCount: total.purchasesCount, value: total.value, largestPurchase };
};

const PURCHASE_SELECT = Object.freeze({
  pur_id: true,
  pur_invoice_number: true,
  pur_confirmed_at: true,
  pur_subtotal: true,
  pur_total: true,
  tbl_suppliers: { select: { sup_business_name: true } },
});

/** Las compras confirmadas del periodo (de un proveedor, si viene), las más recientes primero. */
export const paginationPurchases = async ({ from, to, supId, first, rows }) => {
  const period = resolvePeriod({ from, to });
  const where = {
    pur_state: PURCHASE_STATES.CONFIRMED,
    sta_id: { not: DELETED_STATUS },
    pur_confirmed_at: { gte: new Date(`${period.from}T00:00:00.000Z`), lte: new Date(`${period.to}T23:59:59.999Z`) },
    ...(supId ? { sup_id: supId } : {}),
  };
  const page = await paginate(prisma.tbl_purchases, { where, select: PURCHASE_SELECT, orderBy: [{ pur_confirmed_at: "desc" }, { pur_id: "desc" }] }, { first, rows });
  return {
    ...page,
    results: page.results.map((purchase) => ({
      purId: purchase.pur_id,
      number: purchaseNumber(purchase.pur_id),
      invoiceNumber: purchase.pur_invoice_number,
      date: dateText(purchase.pur_confirmed_at),
      supplierName: purchase.tbl_suppliers?.sup_business_name ?? null,
      subtotal: moneyText(purchase.pur_subtotal),
      total: moneyText(purchase.pur_total),
    })),
  };
};
