// Inventario del tablero (docs/specs/SPEC_TABLERO.md, fase 2, decisiones 17–20): foto de hoy de los
// lotes con existencia. La existencia es la suma de los movimientos (INV-I1) y el costo del lote, el
// promedio de sus compras (lotUnitCosts, el mismo que lleva la venta). Se arma en memoria sobre los
// lotes vivos, como Existencias (riesgo anotado en la spec).
import { Prisma } from "@prisma/client";
import { prisma } from "../../../common/configs/prismaClient.js";
import { SETTINGS } from "../../../common/constants/settings.constants.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { moneyText, sumMoney } from "../../../common/utils/money.utils.js";
import { resolvePagination } from "../../../common/utils/pagination.utils.js";
import { getSettingValue } from "../settings/settings.service.js";
import { lotUnitCosts } from "../../inventory/stock/stockLedger.js";
import { addMonthsText } from "../../inventory/stock/stock.service.js";
import { STATES as SALE_STATES, todayText } from "../../sales/sales/salesTerms.js";
import { addDays, dateText, daysBetween, daysSince, EXPIRY_BUCKETS, expiryBucket, IDLE_DAYS, intOf, lotValue } from "./dashboardTerms.js";

/** Lotes con existencia, con su producto. */
const loadStockLots = async () => {
  const rows = await prisma.$queryRaw`
    SELECT lt.lot_id, lt.prd_id, lt.lot_number, lt.lot_expiry_date, p.prd_code, p.prd_name, SUM(mv.mov_quantity) AS quantity
    FROM tbl_inventory_movements mv
    JOIN tbl_inventory_lots lt ON lt.lot_id = mv.lot_id
    JOIN tbl_products p ON p.prd_id = lt.prd_id
    GROUP BY lt.lot_id, lt.prd_id, lt.lot_number, lt.lot_expiry_date, p.prd_code, p.prd_name
    HAVING SUM(mv.mov_quantity) > 0`;
  const costs = await lotUnitCosts(prisma, rows.map((row) => row.lot_id));
  return rows.map((row) => {
    const quantity = intOf(row.quantity);
    const unitCost = costs.get(row.lot_id) ?? null;
    return {
      lotId: row.lot_id,
      prdId: row.prd_id,
      productCode: row.prd_code,
      productName: row.prd_name,
      lotNumber: row.lot_number,
      expiryDate: dateText(row.lot_expiry_date),
      quantity,
      unitCost,
      value: lotValue(unitCost, quantity),
    };
  });
};

/** Productos con mínimo y lotes cuya existencia total está en el mínimo o debajo (regla de Existencias). */
const countBelowMinimum = async () => {
  const rows = await prisma.$queryRaw`
    SELECT COUNT(*) AS total FROM (
      SELECT p.prd_id
      FROM tbl_products p
      JOIN tbl_inventory_lots lt ON lt.prd_id = p.prd_id
      LEFT JOIN tbl_inventory_movements mv ON mv.lot_id = lt.lot_id
      WHERE p.prd_min_stock IS NOT NULL
      GROUP BY p.prd_id, p.prd_min_stock
      HAVING COALESCE(SUM(mv.mov_quantity), 0) <= p.prd_min_stock
    ) below`;
  return intOf(rows[0]?.total);
};

const summarize = (lots) => {
  const costed = lots.filter((lot) => lot.value !== null);
  return {
    lots: lots.length,
    units: lots.reduce((acc, lot) => acc + lot.quantity, 0),
    value: moneyText(sumMoney(costed.map((lot) => lot.value))),
  };
};

/** Valor, riesgo por vencimiento y productos bajo el mínimo (decisiones 17–19). */
export const getInventorySummary = async ({ today = todayText() } = {}) => {
  const [lots, belowMinimum, months] = await Promise.all([loadStockLots(), countBelowMinimum(), getSettingValue(SETTINGS.EXPIRY_WARNING_MONTHS.key)]);
  const warningMonths = Number.parseInt(months, 10);
  const warningLimit = addMonthsText(today, warningMonths);
  const all = summarize(lots);
  const risk = summarize(lots.filter((lot) => lot.expiryDate !== null && lot.expiryDate <= warningLimit));
  return {
    today,
    value: all.value,
    units: all.units,
    lotsCount: all.lots,
    uncostedUnits: lots.filter((lot) => lot.value === null).reduce((acc, lot) => acc + lot.quantity, 0),
    riskValue: risk.value,
    riskUnits: risk.units,
    warningMonths,
    belowMinimum,
    buckets: EXPIRY_BUCKETS.map((bucket) => ({ key: bucket.key, label: bucket.label, ...summarize(lots.filter((lot) => expiryBucket(lot.expiryDate, today) === bucket.key)) })),
  };
};

const pageOf = (items, pagination) => {
  const { skip, take, page } = resolvePagination(pagination);
  return { results: items.slice(skip, skip + take), total: items.length, page, limit: take, totalPages: Math.ceil(items.length / take) };
};

const byExpiry = (a, b) => (a.expiryDate ?? "9999").localeCompare(b.expiryDate ?? "9999") || a.productCode.localeCompare(b.productCode, "es") || a.lotId - b.lotId;

/** Los lotes con existencia de un tramo de vencimiento, del que vence primero (decisión 18). */
export const paginationExpiryLots = async ({ bucket, first, rows, today = todayText() }) => {
  const lots = (await loadStockLots()).filter((lot) => expiryBucket(lot.expiryDate, today) === bucket).sort(byExpiry);
  const page = pageOf(lots, { first, rows });
  return {
    ...page,
    results: page.results.map((lot) => ({
      ...lot,
      daysToExpiry: lot.expiryDate ? daysBetween(today, lot.expiryDate) : null,
      unitCost: moneyText(lot.unitCost),
      value: moneyText(lot.value),
    })),
  };
};

/** Última venta despachada de cada producto. */
const lastSaleByProduct = async (prdIds) => {
  if (!prdIds.length) return new Map();
  const rows = await prisma.$queryRaw`
    SELECT l.prd_id, MAX(s.sal_date) AS last_date
    FROM tbl_sale_lines l
    JOIN tbl_sales s ON s.sal_id = l.sal_id
    WHERE s.sal_state = ${SALE_STATES.DISPATCHED} AND s.sta_id <> ${DELETED_STATUS} AND l.prd_id IN (${Prisma.join(prdIds)})
    GROUP BY l.prd_id`;
  return new Map(rows.map((row) => [row.prd_id, dateText(row.last_date)]));
};

/** Más dinero detenido primero; sin costo, al final. */
const byStoppedValue = (a, b) => {
  if (a.value === null && b.value === null) return 0;
  if (a.value === null) return 1;
  if (b.value === null) return -1;
  return b.value.comparedTo(a.value);
};

/**
 * Productos con existencia y sin venta despachada en los últimos `days` días (decisión 20), del que
 * tiene más dinero detenido al que menos; los sin costo, al final.
 */
export const paginationIdleProducts = async ({ days = IDLE_DAYS.default, first, rows, today = todayText() }) => {
  const lots = await loadStockLots();
  const products = new Map();
  for (const lot of lots) {
    const product = products.get(lot.prdId) ?? { prdId: lot.prdId, code: lot.productCode, name: lot.productName, quantity: 0, values: [], uncosted: false };
    product.quantity += lot.quantity;
    if (lot.value === null) product.uncosted = true;
    else product.values.push(lot.value);
    products.set(lot.prdId, product);
  }
  const lastSales = await lastSaleByProduct([...products.keys()]);
  const cutoff = addDays(today, -days + 1);
  const idle = [...products.values()]
    .map((product) => ({ ...product, value: product.values.length ? sumMoney(product.values) : null, lastSaleDate: lastSales.get(product.prdId) ?? null }))
    .filter((product) => !product.lastSaleDate || product.lastSaleDate < cutoff)
    .sort((a, b) => byStoppedValue(a, b) || a.code.localeCompare(b.code, "es"));
  const page = pageOf(idle, { first, rows });
  return {
    ...page,
    results: page.results.map((product) => ({
      prdId: product.prdId,
      code: product.code,
      name: product.name,
      quantity: product.quantity,
      value: moneyText(product.value),
      partialCost: product.uncosted,
      lastSaleDate: product.lastSaleDate,
      daysWithoutSale: daysSince(product.lastSaleDate, today),
    })),
  };
};
