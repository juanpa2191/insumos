// Historial de precios de los productos (docs/specs/SPEC_HISTORIAL_PRECIOS.md): consulta de solo lectura.
// El costo sale de las líneas de las compras confirmadas (una compra = un punto, promedio ponderado si
// trae varios lotes); el precio de venta, de la bitácora del producto (INV-P1), con su origen leído por
// aud_operation_id (la confirmación de la compra o el despacho de la venta comparten la operación).
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS } from "../../../common/services/audit.service.js";
import { moneyText, percentText, variationPercent, weightedUnitCost } from "../../../common/utils/money.utils.js";
import { resolvePagination } from "../../../common/utils/pagination.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { notFound } from "../../../common/utils/httpError.utils.js";
import { purchaseNumber, STATES as PURCHASE_STATES } from "../../purchasing/purchases/purchasesTerms.js";
import { saleNumber } from "../../sales/sales/salesTerms.js";

export const HISTORY_LIMIT = 100;
export const TRENDS = Object.freeze({ UP: "UP", DOWN: "DOWN", SAME: "SAME" });
const PRICE_FIELDS = ["prd_sale_price", "prd_profit_percent"];

const dateText = (value) => (value ? value.toISOString().slice(0, 10) : null);

const PRODUCT_SELECT = Object.freeze({ prd_id: true, prd_code: true, prd_name: true, prd_sale_price: true, prd_profit_percent: true, sta_id: true });

const LINE_SELECT = Object.freeze({
  prd_id: true,
  pur_id: true,
  pul_quantity: true,
  pul_net_unit_cost: true,
  tbl_purchases: { select: { pur_invoice_date: true, pur_invoice_number: true, tbl_suppliers: { select: { sup_business_name: true } } } },
});

/** Solo compras confirmadas y no eliminadas (SPEC_HISTORIAL_PRECIOS, decisión 4). El costo es el neto, con los descuentos (DESGLOSE_DESCUENTO_FECHA_PAGO). */
const confirmedLines = (where) =>
  prisma.tbl_purchase_lines.findMany({ where: { ...where, tbl_purchases: { pur_state: PURCHASE_STATES.CONFIRMED, sta_id: { not: DELETED_STATUS } } }, select: LINE_SELECT });

/**
 * Agrupa las líneas por compra (decisión 5) y calcula la variación frente a la compra anterior
 * (decisión 6). Devuelve la más reciente primero.
 */
export const purchasePoints = (lines) => {
  const byPurchase = new Map();
  for (const line of lines) {
    const point = byPurchase.get(line.pur_id) ?? { purId: line.pur_id, purchase: line.tbl_purchases, entries: [] };
    point.entries.push({ quantity: line.pul_quantity, unitCost: line.pul_net_unit_cost });
    byPurchase.set(line.pur_id, point);
  }
  const ascending = [...byPurchase.values()]
    .map((p) => ({ ...p, date: dateText(p.purchase.pur_invoice_date), cost: weightedUnitCost(p.entries), quantity: p.entries.reduce((acc, e) => acc + e.quantity, 0) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.purId - b.purId);
  return ascending
    .map((p, i) => ({
      purId: p.purId,
      number: purchaseNumber(p.purId),
      invoiceDate: p.date,
      invoiceNumber: p.purchase.pur_invoice_number,
      supplierName: p.purchase.tbl_suppliers?.sup_business_name ?? null,
      quantity: p.quantity,
      unitCost: moneyText(p.cost),
      variationPercent: i > 0 ? percentText(variationPercent(ascending[i - 1].cost, p.cost)) : null,
    }))
    .reverse();
};

/** Origen de cada operación: "Compra C-…", "Venta V-…" o "Producto" (decisión 7). */
const sourcesOf = async (operationIds) => {
  if (!operationIds.length) return new Map();
  const rows = await prisma.tbl_audit_log.findMany({
    where: {
      aud_operation_id: { in: operationIds },
      OR: [
        { aud_entity: AUDIT_ENTITIES.PURCHASE, aud_operation: AUDIT_OPERATIONS.CONFIRM },
        { aud_entity: AUDIT_ENTITIES.SALE, aud_operation: AUDIT_OPERATIONS.DISPATCH },
      ],
    },
    select: { aud_operation_id: true, aud_entity: true, aud_record_id: true },
  });
  const sources = new Map();
  for (const row of rows) {
    const id = Number(row.aud_record_id);
    sources.set(row.aud_operation_id, row.aud_entity === AUDIT_ENTITIES.PURCHASE ? `Compra ${purchaseNumber(id)}` : `Venta ${saleNumber(id)}`);
  }
  return sources;
};

/** Cambios del precio de venta y el porcentaje, una fila por operación, el más reciente primero. */
const salePriceChanges = async (prdId) => {
  const rows = await prisma.tbl_audit_log.findMany({
    where: { aud_entity: AUDIT_ENTITIES.PRODUCT, aud_record_id: String(prdId), aud_field: { in: PRICE_FIELDS } },
    select: { aud_operation_id: true, aud_operation: true, aud_field: true, aud_old_value: true, aud_new_value: true, aud_create_at: true, tbl_users: USER_NAME_SELECT },
    orderBy: [{ aud_create_at: "desc" }, { aud_id: "desc" }],
    take: HISTORY_LIMIT * PRICE_FIELDS.length,
  });
  const byOperation = new Map();
  for (const row of rows) {
    const change = byOperation.get(row.aud_operation_id) ?? {
      operationId: row.aud_operation_id,
      date: row.aud_create_at,
      userName: userFullName(row.tbl_users),
      isCreation: row.aud_operation === AUDIT_OPERATIONS.CREATE,
      oldPrice: null,
      newPrice: null,
      oldPercent: null,
      newPercent: null,
    };
    if (row.aud_field === "prd_sale_price") Object.assign(change, { oldPrice: row.aud_old_value, newPrice: row.aud_new_value });
    else Object.assign(change, { oldPercent: row.aud_old_value, newPercent: row.aud_new_value });
    byOperation.set(row.aud_operation_id, change);
  }
  const changes = [...byOperation.values()].slice(0, HISTORY_LIMIT);
  const sources = await sourcesOf(changes.map((c) => c.operationId));
  return changes.map(({ operationId, isCreation, ...change }) => ({
    ...change,
    variationPercent: percentText(variationPercent(change.oldPrice, change.newPrice)),
    source: sources.get(operationId) ?? (isCreation ? "Producto (creación)" : "Producto"),
  }));
};

/** Historial de un producto: compras confirmadas y cambios del precio de venta (últimos 100 de cada uno). */
export const getPriceHistory = async (prdId) => {
  const product = await prisma.tbl_products.findFirst({ where: { prd_id: prdId, sta_id: { not: DELETED_STATUS } }, select: PRODUCT_SELECT });
  if (!product) throw notFound("No se encontró el producto.");
  const [lines, salePrices] = await Promise.all([confirmedLines({ prd_id: prdId }), salePriceChanges(prdId)]);
  const purchases = purchasePoints(lines).slice(0, HISTORY_LIMIT);
  const lastCost = purchases[0]?.unitCost ?? null;
  return {
    product: {
      prdId: product.prd_id,
      code: product.prd_code,
      name: product.prd_name,
      salePrice: moneyText(product.prd_sale_price),
      profitPercent: percentText(product.prd_profit_percent),
      lastCost,
      marginPercent: percentText(variationPercent(lastCost, product.prd_sale_price)),
    },
    purchases,
    salePrices,
  };
};

const trendOf = (variation) => {
  if (variation === null) return TRENDS.SAME;
  if (variation.startsWith("-")) return TRENDS.DOWN;
  return /[1-9]/.test(variation) ? TRENDS.UP : TRENDS.SAME;
};

/**
 * Productos con compras confirmadas, con el último costo y su variación frente a la compra anterior
 * (la tarjeta del inicio). Se calcula en memoria y se pagina (decisión 9). Filtros: texto en el código o
 * el nombre, y la tendencia.
 */
export const paginationPriceChanges = async ({ first, rows, page, limit, search, trend }) => {
  const text = typeof search === "string" ? search.trim() : "";
  const lines = await confirmedLines(
    text ? { tbl_products: { sta_id: { not: DELETED_STATUS }, OR: [{ prd_code: { contains: text } }, { prd_name: { contains: text } }] } } : { tbl_products: { sta_id: { not: DELETED_STATUS } } }
  );
  const byProduct = new Map();
  for (const line of lines) byProduct.set(line.prd_id, [...(byProduct.get(line.prd_id) ?? []), line]);
  const products = byProduct.size
    ? await prisma.tbl_products.findMany({ where: { prd_id: { in: [...byProduct.keys()] } }, select: PRODUCT_SELECT })
    : [];

  const all = products
    .map((product) => {
      const [last, previous] = purchasePoints(byProduct.get(product.prd_id));
      return {
        prdId: product.prd_id,
        code: product.prd_code,
        name: product.prd_name,
        lastCost: last.unitCost,
        previousCost: previous?.unitCost ?? null,
        variationPercent: last.variationPercent,
        trend: trendOf(last.variationPercent),
        lastPurchaseDate: last.invoiceDate,
        lastPurchaseId: last.purId,
        supplierName: last.supplierName,
        purchaseCount: new Set(byProduct.get(product.prd_id).map((l) => l.pur_id)).size,
        salePrice: moneyText(product.prd_sale_price),
        profitPercent: percentText(product.prd_profit_percent),
        marginPercent: percentText(variationPercent(last.unitCost, product.prd_sale_price)),
      };
    })
    .filter((row) => !trend || row.trend === trend)
    .sort((a, b) => b.lastPurchaseDate.localeCompare(a.lastPurchaseDate) || b.lastPurchaseId - a.lastPurchaseId);

  const { skip, take, page: current } = resolvePagination({ first, rows, page, limit });
  return { results: all.slice(skip, skip + take).map(({ lastPurchaseId, ...row }) => row), total: all.length, page: current, limit: take, totalPages: Math.ceil(all.length / take) };
};
