// Compras por proveedor del tablero (docs/specs/SPEC_TABLERO.md, fase 2, decisión 21): compras
// confirmadas no eliminadas por fecha de factura, valor sin IVA. Solo lectura; sumas en MySQL con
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
      AND pu.pur_invoice_date BETWEEN ${from} AND ${to}`;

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

const PURCHASE_SELECT = Object.freeze({
  pur_id: true,
  pur_invoice_number: true,
  pur_invoice_date: true,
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
    pur_invoice_date: { gte: new Date(`${period.from}T00:00:00.000Z`), lte: new Date(`${period.to}T00:00:00.000Z`) },
    ...(supId ? { sup_id: supId } : {}),
  };
  const page = await paginate(prisma.tbl_purchases, { where, select: PURCHASE_SELECT, orderBy: [{ pur_invoice_date: "desc" }, { pur_id: "desc" }] }, { first, rows });
  return {
    ...page,
    results: page.results.map((purchase) => ({
      purId: purchase.pur_id,
      number: purchaseNumber(purchase.pur_id),
      invoiceNumber: purchase.pur_invoice_number,
      date: dateText(purchase.pur_invoice_date),
      supplierName: purchase.tbl_suppliers?.sup_business_name ?? null,
      subtotal: moneyText(purchase.pur_subtotal),
      total: moneyText(purchase.pur_total),
    })),
  };
};
