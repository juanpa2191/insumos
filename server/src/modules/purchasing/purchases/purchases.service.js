// Compras: workflow con operación entre módulos (docs/specs/SPEC_COMPRAS.md; WORKFLOW_STANDARD,
// CROSS_MODULE_OPERATION). Las reglas puras están en purchasesTerms.js; las escrituras del inventario,
// en inventory/stock/stockLedger.js, que recibe el tx de esta transacción.
//
// Orden de bloqueo (ADR-0004): COMPRA → PROVEEDOR → PRODUCTO → LOTE. Los ids que se bloquean se leen
// antes del bloqueo y se verifican bajo bloqueo; si cambiaron, 409 para reintentar (STATE_MACHINE,
// "El id del padre").
import { prisma } from "../../../common/configs/prismaClient.js";
import { ACTIVE_STATUS, DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { productTypeById } from "../../../common/constants/productTypes.constants.js";
import { REASON_SCOPES, reasonsOfScope, transitionReasonById } from "../../../common/constants/transitionReasons.constants.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, diffFields, writeAudit } from "../../../common/services/audit.service.js";
import { findExportRows, renderExport } from "../../../common/services/export.service.js";
import { containsFilter, dateRangeFilter, filtersWhere, idFilter, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { countBy, facetOptions, withoutFilters } from "../../../common/utils/facets.utils.js";
import { moneyText, percentText } from "../../../common/utils/money.utils.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { addMovement, addSerials, MOVEMENT_TYPES, obtainLot, reverseEntries } from "../../inventory/stock/stockLedger.js";
import { notifyLowStockCrossings, removedByProduct } from "../../inventory/stock/stockAlerts.js";
import { publishNotifications } from "../../../common/services/notification.service.js";
import { applySalePrices } from "../../admin/products/products.service.js";
import { PRICE_MESSAGES } from "../../admin/products/productPricing.js";
import { assertInvoicePending, markInvoiceRegistered } from "../receivedInvoices/invoiceRegistration.js";
import { assertNoPayments, assertPaymentsFit } from "../supplierPayments/purchasePayments.js";
import {
  ACTION_NAMES,
  assertReadyToConfirm,
  assertStateAllows,
  assertTransition,
  dateText,
  historyRow,
  linesSetPrices,
  linesText,
  MESSAGES,
  parsePurchaseNumber,
  previewAmounts,
  purchaseNumber,
  resolveHeader,
  resolveLines,
  STATE_ALLOWS,
  STATE_NAMES,
  STATES,
} from "./purchasesTerms.js";

const AUDITED_FIELDS = ["sup_id", "pur_invoice_number", "pur_invoice_date", "pur_notes", "pur_discount_percent", "pur_subtotal", "pur_discount", "pur_vat", "pur_total", "pur_state", "sta_id", "lines"];

export const PURCHASE_SORT_FIELDS = Object.freeze({
  number: (dir) => [{ pur_id: dir }],
  invoiceDate: (dir) => [{ pur_invoice_date: dir }, { pur_id: dir }],
  supplier: (dir) => [{ tbl_suppliers: { sup_business_name: dir } }, { pur_id: "desc" }],
  total: (dir) => [{ pur_total: dir }, { pur_id: "desc" }],
  updatedAt: (dir) => [{ pur_update_at: dir }, { pur_id: "desc" }],
});

const SUPPLIER_SELECT = Object.freeze({ select: { sup_id: true, sup_business_name: true, sup_document_number: true, sup_check_digit: true, sta_id: true } });

const LIST_SELECT = Object.freeze({
  pur_id: true,
  sup_id: true,
  pur_invoice_number: true,
  pur_invoice_date: true,
  pur_state: true,
  pur_subtotal: true,
  pur_discount_percent: true,
  pur_discount: true,
  pur_vat: true,
  pur_total: true,
  pur_notes: true,
  pur_confirmed_at: true,
  pur_update_at: true,
  tbl_suppliers: SUPPLIER_SELECT,
  updated_by_user: USER_NAME_SELECT,
  _count: { select: { tbl_purchase_lines: true } },
});

const PRODUCT_FIELDS = Object.freeze({
  prd_id: true,
  prd_code: true,
  prd_name: true,
  pty_id: true,
  prd_tracks_lot: true,
  prd_tracks_expiry: true,
  prd_sale_price: true,
  prd_profit_percent: true,
  bra_id: true,
  lab_id: true,
  prd_sanitary_registration: true,
  sta_id: true,
});

const NAME_SELECTS = Object.freeze({ tbl_brands: { select: { bra_name: true } }, tbl_laboratories: { select: { lab_name: true } } });

const DETAIL_SELECT = Object.freeze({
  ...LIST_SELECT,
  tbl_purchase_lines: {
    orderBy: { pul_order: "asc" },
    include: { tbl_products: { select: PRODUCT_FIELDS }, ...NAME_SELECTS, tbl_purchase_line_serials: { select: { pls_serial: true }, orderBy: { pls_id: "asc" } } },
  },
  tbl_purchase_status_history: {
    orderBy: { psh_id: "asc" },
    select: { psh_action: true, psh_from_state: true, psh_to_state: true, trr_id: true, psh_observation: true, psh_create_at: true, tbl_users: USER_NAME_SELECT },
  },
});

const toDto = (row) => ({
  purId: row.pur_id,
  number: purchaseNumber(row.pur_id),
  supId: row.sup_id,
  supplierName: row.tbl_suppliers?.sup_business_name ?? null,
  supplierDocument: row.tbl_suppliers ? formatDocument(row.tbl_suppliers.sup_document_number, row.tbl_suppliers.sup_check_digit) : null,
  invoiceNumber: row.pur_invoice_number,
  invoiceDate: dateText(row.pur_invoice_date),
  state: row.pur_state,
  stateName: STATE_NAMES[row.pur_state],
  subtotal: moneyText(row.pur_subtotal),
  // Descuento de la compra (DESGLOSE_DESCUENTO_FECHA_PAGO): no baja el IVA.
  discountPercent: percentText(row.pur_discount_percent),
  discount: moneyText(row.pur_discount),
  vat: moneyText(row.pur_vat),
  total: moneyText(row.pur_total),
  notes: row.pur_notes,
  lineCount: row._count?.tbl_purchase_lines ?? 0,
  confirmedAt: row.pur_confirmed_at,
  allowedActions: [...(STATE_ALLOWS[row.pur_state] ?? [])],
  updatedAt: row.pur_update_at,
  updatedByName: userFullName(row.updated_by_user),
});

const lineDto = (line) => {
  const product = line.tbl_products;
  const type = productTypeById(product.pty_id);
  return {
    pulId: line.pul_id,
    prdId: line.prd_id,
    productCode: product.prd_code,
    productName: product.prd_name,
    tracksLot: product.prd_tracks_lot,
    tracksExpiry: product.prd_tracks_expiry,
    usesSerial: Boolean(type?.usesSerial),
    quantity: line.pul_quantity,
    unitCost: moneyText(line.pul_unit_cost),
    discountPercent: percentText(line.pul_discount_percent),
    discount: moneyText(line.pul_discount),
    vatRate: percentText(line.pul_vat_rate),
    subtotal: moneyText(line.pul_subtotal),
    purchaseDiscount: moneyText(line.pul_purchase_discount),
    vat: moneyText(line.pul_vat),
    total: moneyText(line.pul_total),
    netUnitCost: moneyText(line.pul_net_unit_cost),
    lotNumber: line.pul_lot_number,
    expiryDate: dateText(line.pul_expiry_date),
    // Marca, laboratorio y registro que pasan al lote (DESGLOSE_LOTE_MARCA_REGISTRO).
    braId: line.bra_id,
    brandName: line.tbl_brands?.bra_name ?? null,
    labId: line.lab_id,
    laboratoryName: line.tbl_laboratories?.lab_name ?? null,
    sanitaryRegistration: line.pul_sanitary_registration,
    serials: line.tbl_purchase_line_serials.map((s) => s.pls_serial),
    // Precio de venta actual del producto y el nuevo que pasa al confirmar (SPEC_PRECIO_GANANCIA).
    currentSalePrice: moneyText(product.prd_sale_price),
    currentProfitPercent: percentText(product.prd_profit_percent),
    newSalePrice: moneyText(line.pul_new_sale_price),
    newProfitPercent: percentText(line.pul_new_profit_percent),
  };
};

const toDetailDto = (row) => ({
  ...toDto(row),
  lines: row.tbl_purchase_lines.map(lineDto),
  history: row.tbl_purchase_status_history.map((h) => ({
    action: h.psh_action,
    actionName: ACTION_NAMES[h.psh_action] ?? h.psh_action,
    fromState: h.psh_from_state,
    toState: h.psh_to_state,
    toStateName: STATE_NAMES[h.psh_to_state],
    reasonName: h.trr_id ? (transitionReasonById(h.trr_id)?.name ?? null) : null,
    observation: h.psh_observation,
    createdAt: h.psh_create_at,
    createdByName: userFullName(h.tbl_users),
  })),
});

// — Listado, opciones de filtro y reporte (DEC-013, DEC-022, DEC-027, DEC-040) —

/** Filtros del listado; `state` es la pestaña del workflow (no es sta_id). */
export const purchaseListQuery = ({ sortField, sortOrder, number, invoiceNumber, supId, prdId, dateFrom, dateTo, state }) => {
  const purId = number ? parsePurchaseNumber(number) : null;
  const where = filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
    number ? { pur_id: purId ?? 0 } : null,
    containsFilter("pur_invoice_number", invoiceNumber),
    idFilter("sup_id", supId),
    prdId ? { tbl_purchase_lines: { some: { prd_id: prdId } } } : null,
    dateRangeFilter("pur_invoice_date", dateFrom, dateTo),
  ]);
  return {
    where,
    whereWithState: state ? { AND: [where, { pur_state: state }] } : where,
    orderBy: resolveOrderBy(PURCHASE_SORT_FIELDS, sortField, sortOrder ?? -1, "number"),
  };
};

const countByState = async (where) => {
  const groups = await prisma.tbl_purchases.groupBy({ by: ["pur_state"], where, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.pur_state, g._count._all]));
};

export const paginationPurchases = async ({ first, rows, page, limit, ...filters }) => {
  const { where, whereWithState, orderBy } = purchaseListQuery(filters);
  const [result, stateCounts] = await Promise.all([
    paginate(prisma.tbl_purchases, { where: whereWithState, select: LIST_SELECT, orderBy }, { first, rows, page, limit }),
    countByState(where),
  ]);
  return { ...result, results: result.results.map(toDto), stateCounts };
};

/** Proveedores y productos que tienen compras entre las que dejan pasar los demás filtros. */
export const getPurchaseFilterOptions = async ({ first, rows, page, limit, sortField, sortOrder, ...filters }) => {
  const whereWithout = (key) => purchaseListQuery(withoutFilters(filters, [key])).whereWithState;
  const [suppliers, productPairs] = await Promise.all([
    countBy(prisma.tbl_purchases, whereWithout("supId"), "sup_id"),
    prisma.tbl_purchase_lines.groupBy({ by: ["prd_id", "pur_id"], where: { tbl_purchases: whereWithout("prdId") } }),
  ]);
  const products = new Map();
  for (const pair of productPairs) products.set(pair.prd_id, (products.get(pair.prd_id) ?? 0) + 1);

  const supplierIds = [...new Set([...suppliers.keys(), ...(filters.supId ? [filters.supId] : [])])];
  const productIds = [...new Set([...products.keys(), ...(filters.prdId ? [filters.prdId] : [])])];
  const [supplierRows, productRows] = await Promise.all([
    prisma.tbl_suppliers.findMany({ where: { sup_id: { in: supplierIds } }, select: { sup_id: true, sup_business_name: true } }),
    prisma.tbl_products.findMany({ where: { prd_id: { in: productIds } }, select: { prd_id: true, prd_code: true, prd_name: true } }),
  ]);
  const supplierNames = new Map(supplierRows.map((r) => [r.sup_id, r.sup_business_name]));
  const productNames = new Map(productRows.map((r) => [r.prd_id, `${r.prd_code} · ${r.prd_name}`]));
  return {
    supId: facetOptions(suppliers, (id) => supplierNames.get(id), filters.supId),
    prdId: facetOptions(products, (id) => productNames.get(id), filters.prdId),
  };
};

const EXPORT_COLUMNS = Object.freeze([
  { header: "Número", key: "number", width: 11 },
  { header: "Estado", key: "stateName", width: 11 },
  { header: "Proveedor", key: "supplierName", width: 30, wrap: true },
  { header: "Documento", key: "supplierDocument", width: 15 },
  { header: "Factura", key: "invoiceNumber", width: 14 },
  { header: "Fecha de pago", key: "invoiceDate", width: 12 },
  { header: "Líneas", key: "lineCount", width: 7 },
  { header: "Subtotal", key: "subtotal", width: 14, type: "money" },
  { header: "Descuento", key: "discount", width: 13, type: "money" },
  { header: "IVA", key: "vat", width: 12, type: "money" },
  { header: "Total", key: "total", width: 14, type: "money" },
  { header: "Observaciones", key: "notes", width: 30, wrap: true },
]);

/** Detalle del reporte: una fila por producto comprado, con los datos de su compra. */
const EXPORT_DETAIL_COLUMNS = Object.freeze([
  { header: "Número", key: "number", width: 11 },
  { header: "Estado", key: "stateName", width: 13 },
  { header: "Proveedor", key: "supplierName", width: 18, wrap: true },
  { header: "Factura", key: "invoiceNumber", width: 11 },
  { header: "Fecha de pago", key: "invoiceDate", width: 13 },
  { header: "Código", key: "productCode", width: 9 },
  { header: "Producto", key: "productName", width: 30, wrap: true },
  { header: "Cantidad", key: "quantity", width: 11, type: "number" },
  { header: "Costo unitario sin IVA", key: "unitCost", width: 17, type: "money" },
  { header: "% dcto.", key: "discountPercent", width: 8, type: "percent" },
  { header: "Descuento", key: "discount", width: 13, type: "money" },
  { header: "IVA %", key: "vatRate", width: 7, type: "percent" },
  { header: "Subtotal", key: "subtotal", width: 17, type: "money" },
  { header: "Dcto. compra", key: "purchaseDiscount", width: 13, type: "money" },
  { header: "IVA", key: "vat", width: 14, type: "money" },
  { header: "Total", key: "total", width: 17, type: "money" },
  { header: "Costo neto", key: "netUnitCost", width: 14, type: "money" },
  { header: "Lote", key: "lotNumber", width: 14 },
  { header: "Vencimiento", key: "expiryDate", width: 15 },
  { header: "Marca", key: "brandName", width: 16, wrap: true },
  { header: "Laboratorio", key: "laboratoryName", width: 16, wrap: true },
  { header: "Registro sanitario", key: "sanitaryRegistration", width: 20, wrap: true },
  { header: "Seriales", key: "serials", width: 12, wrap: true },
]);

const EXPORT_LINE_SELECT = Object.freeze({
  pur_id: true,
  pul_order: true,
  pul_quantity: true,
  pul_unit_cost: true,
  pul_discount_percent: true,
  pul_discount: true,
  pul_vat_rate: true,
  pul_subtotal: true,
  pul_purchase_discount: true,
  pul_vat: true,
  pul_total: true,
  pul_net_unit_cost: true,
  pul_lot_number: true,
  pul_expiry_date: true,
  pul_sanitary_registration: true,
  ...NAME_SELECTS,
  tbl_products: { select: { prd_code: true, prd_name: true } },
  tbl_purchase_line_serials: { select: { pls_serial: true }, orderBy: { pls_id: "asc" } },
});

/** Las líneas de las compras del reporte, en el mismo orden que las compras y con el mismo tope. */
const exportDetailRows = async (purchases) => {
  const byId = new Map(purchases.map((p, index) => [p.purId, { purchase: p, index }]));
  const lines = await findExportRows(
    prisma.tbl_purchase_lines,
    { where: { pur_id: { in: [...byId.keys()] } }, select: EXPORT_LINE_SELECT, orderBy: [{ pur_id: "asc" }, { pul_order: "asc" }] },
    { allowEmpty: true }
  );
  return lines
    .map((line) => ({ line, ...byId.get(line.pur_id) }))
    .sort((a, b) => a.index - b.index || a.line.pul_order - b.line.pul_order)
    .map(({ line, purchase }) => ({
      number: purchase.number,
      stateName: purchase.stateName,
      supplierName: purchase.supplierName,
      invoiceNumber: purchase.invoiceNumber,
      invoiceDate: purchase.invoiceDate,
      productCode: line.tbl_products.prd_code,
      productName: line.tbl_products.prd_name,
      quantity: line.pul_quantity,
      unitCost: moneyText(line.pul_unit_cost),
      discountPercent: percentText(line.pul_discount_percent),
      discount: moneyText(line.pul_discount),
      vatRate: percentText(line.pul_vat_rate),
      subtotal: moneyText(line.pul_subtotal),
      purchaseDiscount: moneyText(line.pul_purchase_discount),
      vat: moneyText(line.pul_vat),
      total: moneyText(line.pul_total),
      netUnitCost: moneyText(line.pul_net_unit_cost),
      lotNumber: line.pul_lot_number,
      expiryDate: dateText(line.pul_expiry_date),
      brandName: line.tbl_brands?.bra_name ?? null,
      laboratoryName: line.tbl_laboratories?.lab_name ?? null,
      sanitaryRegistration: line.pul_sanitary_registration,
      serials: line.tbl_purchase_line_serials.map((s) => s.pls_serial).join(", ") || null,
    }));
};

const describeFilters = async ({ number, invoiceNumber, supId, prdId, dateFrom, dateTo, state }) => {
  const supplier = supId ? await prisma.tbl_suppliers.findUnique({ where: { sup_id: supId }, select: { sup_business_name: true } }) : null;
  const product = prdId ? await prisma.tbl_products.findUnique({ where: { prd_id: prdId }, select: { prd_code: true, prd_name: true } }) : null;
  const entries = [
    ["Número", number],
    ["Factura", invoiceNumber],
    ["Proveedor", supplier?.sup_business_name],
    ["Producto", product ? `${product.prd_code} · ${product.prd_name}` : null],
    ["Pago desde", dateFrom],
    ["Pago hasta", dateTo],
    ["Estado", state ? STATE_NAMES[state] : null],
  ];
  return entries.filter(([, value]) => value).map(([label, value]) => ({ label, value: String(value) }));
};

export const exportPurchases = async ({ format, first, rows, page, limit, ...filters }) => {
  const { whereWithState, orderBy } = purchaseListQuery(filters);
  const found = await findExportRows(prisma.tbl_purchases, { where: whereWithState, select: LIST_SELECT, orderBy });
  const purchases = found.map(toDto);
  // Encabezado de cada compra y, aparte, sus productos (segunda hoja en Excel, sección en PDF).
  const details = { title: "Detalle de compras", columns: EXPORT_DETAIL_COLUMNS, rows: await exportDetailRows(purchases) };
  return renderExport({ format, title: "Compras", columns: EXPORT_COLUMNS, rows: purchases, filters: await describeFilters(filters), details });
};

export const getPurchase = async (purId) => {
  const row = await prisma.tbl_purchases.findFirst({ where: { pur_id: purId, sta_id: { not: DELETED_STATUS } }, select: DETAIL_SELECT });
  if (!row) throw notFound(MESSAGES.notFound);
  return toDetailDto(row);
};

/**
 * Costo, descuento e IVA que se proponen para una línea: los últimos con ese proveedor (el costo, antes
 * de descuentos); si no hay, el IVA del producto (o 0), sin costo y sin descuento.
 */
export const getSupplierProductCost = async ({ supId, prdId }) => {
  const [last, product] = await Promise.all([
    prisma.tbl_supplier_products.findFirst({ where: { sup_id: supId, prd_id: prdId } }),
    prisma.tbl_products.findUnique({ where: { prd_id: prdId }, select: { prd_vat_rate: true } }),
  ]);
  if (last) {
    return {
      unitCost: moneyText(last.spr_last_unit_cost),
      discountPercent: percentText(last.spr_last_discount_percent),
      vatRate: percentText(last.spr_last_vat_rate),
      lastInvoiceDate: dateText(last.spr_last_invoice_date),
      source: "SUPPLIER",
    };
  }
  return { unitCost: null, discountPercent: "0.00", vatRate: percentText(product?.prd_vat_rate ?? "0"), lastInvoiceDate: null, source: product?.prd_vat_rate ? "PRODUCT" : "NONE" };
};

const PREFIX_HISTORY = 50;
const PREFIXES_SHOWN = 4;
// Sigla del número de factura: las letras del principio, antes del número ("FEVM-746-090" → FEVM).
const PREFIX = /^([A-Z]{1,10})[-\s./]?(?=\d)/;

/**
 * Siglas de las facturas de un proveedor, de la más reciente a la más antigua, sacadas de sus últimas
 * compras (no se guardan aparte: cambian cuando el proveedor cambia de numeración). Pura.
 * @param {string[]} numbers números de factura, el más reciente primero
 * @returns {{ prefix: string, count: number }[]}
 */
export const invoicePrefixes = (numbers) => {
  const found = new Map();
  for (const number of numbers) {
    const prefix = PREFIX.exec(String(number ?? "").toUpperCase())?.[1];
    if (prefix) found.set(prefix, (found.get(prefix) ?? 0) + 1);
  }
  return [...found].slice(0, PREFIXES_SHOWN).map(([prefix, count]) => ({ prefix, count }));
};

/** Siglas que usó el proveedor en sus últimas compras, para proponer el comienzo del número de factura. */
export const getSupplierInvoicePrefixes = async ({ supId }) => {
  const rows = await prisma.tbl_purchases.findMany({
    where: { sup_id: supId },
    select: { pur_invoice_number: true },
    orderBy: { pur_id: "desc" },
    take: PREFIX_HISTORY,
  });
  return invoicePrefixes(rows.map((r) => r.pur_invoice_number));
};

const PRODUCT_LOTS_LIMIT = 20;

/**
 * Lotes ya recibidos de un producto, para proponerlos en la compra (SPEC_COMPRAS, "Lote propuesto"):
 * el más reciente primero (por su última entrada, o por cuándo se registró si no tiene entradas, como
 * los cargados del portafolio sin existencia). Un lote que creó una compra y cuyas entradas se anularon
 * todas (p. ej. un lote mal digitado) no se propone. El lote y el vencimiento siguen siendo de la
 * mercancía recibida, no del producto, igual que su marca, laboratorio y registro sanitario.
 */
export const getProductLots = async ({ prdId }) => {
  const lots = await prisma.tbl_inventory_lots.findMany({
    where: { prd_id: prdId, lot_number_key: { not: "" } },
    select: {
      lot_id: true,
      lot_number: true,
      lot_expiry_date: true,
      pur_id: true,
      lot_create_at: true,
      bra_id: true,
      lab_id: true,
      lot_sanitary_registration: true,
      ...NAME_SELECTS,
    },
  });
  if (!lots.length) return [];
  const groups = await prisma.tbl_inventory_movements.groupBy({
    by: ["lot_id", "mov_type"],
    where: { lot_id: { in: lots.map((l) => l.lot_id) } },
    _sum: { mov_quantity: true },
    _max: { mov_create_at: true },
  });
  const byLot = new Map(lots.map((l) => [l.lot_id, { received: 0, stock: 0, lastReceivedAt: null }]));
  for (const g of groups) {
    const lot = byLot.get(g.lot_id);
    const quantity = g._sum.mov_quantity ?? 0;
    lot.stock += quantity;
    if (g.mov_type === MOVEMENT_TYPES.PURCHASE || g.mov_type === MOVEMENT_TYPES.PURCHASE_CANCEL) lot.received += quantity;
    if (g.mov_type === MOVEMENT_TYPES.PURCHASE) lot.lastReceivedAt = g._max.mov_create_at;
  }
  return lots
    .map((l) => ({ lot: l, ...byLot.get(l.lot_id) }))
    .filter((l) => l.lot.pur_id === null || l.received > 0)
    .map((l) => ({ ...l, recent: (l.lastReceivedAt ?? l.lot.lot_create_at)?.getTime() ?? 0 }))
    .sort((a, b) => b.recent - a.recent || b.lot.lot_id - a.lot.lot_id)
    .slice(0, PRODUCT_LOTS_LIMIT)
    .map((l) => ({
      lotNumber: l.lot.lot_number,
      expiryDate: dateText(l.lot.lot_expiry_date),
      stock: l.stock,
      // Lo que el lote ya guarda: elegirlo en la línea lo propone (un lote repetido con otros datos es 409).
      braId: l.lot.bra_id ?? null,
      brandName: l.lot.tbl_brands?.bra_name ?? null,
      labId: l.lot.lab_id ?? null,
      laboratoryName: l.lot.tbl_laboratories?.lab_name ?? null,
      sanitaryRegistration: l.lot.lot_sanitary_registration ?? null,
    }));
};

/** Vista previa de importes mientras se digita la compra (mismo redondeo que al guardar). */
export const calculatePurchase = ({ lines, discountPercent }) => previewAmounts(lines, discountPercent);

/** Motivos de anulación (selector, solo sesión). */
export const getCancelReasons = () =>
  reasonsOfScope(REASON_SCOPES.PURCHASE_CANCEL).map((r) => ({ trrId: r.id, key: r.key, name: r.name, requiresObservation: r.requiresObservation }));

// — Guardar el borrador —

/**
 * El proveedor existe y está activo; uno inactivo solo si el borrador ya lo tenía. Los productos,
 * igual: no eliminados, y activos salvo los que el borrador ya tenía.
 */
const assertReferences = async (tx, header, productIds, before) => {
  const supplier = await tx.tbl_suppliers.findUnique({ where: { sup_id: header.sup_id }, select: { sta_id: true } });
  const keptSupplier = before?.sup_id === header.sup_id;
  if (!supplier || supplier.sta_id === DELETED_STATUS || (supplier.sta_id !== ACTIVE_STATUS && !keptSupplier)) {
    throw httpError(400, MESSAGES.supplierUnavailable);
  }
  const products = await tx.tbl_products.findMany({ where: { prd_id: { in: productIds } }, select: PRODUCT_FIELDS });
  const byId = new Map(products.map((p) => [p.prd_id, p]));
  const kept = new Set((before?.tbl_purchase_lines ?? []).map((l) => l.prd_id));
  for (const id of productIds) {
    const product = byId.get(id);
    if (!product || product.sta_id === DELETED_STATUS || (product.sta_id !== ACTIVE_STATUS && !kept.has(id))) {
      const label = product?.prd_code ?? `#${id}`;
      throw httpError(400, `El producto ${label} no está disponible. Quítalo de la compra.`);
    }
  }
  return byId;
};

/**
 * La marca y el laboratorio de cada línea existen y no están eliminados (uno inactivo se acepta: es el
 * dato de la mercancía recibida). DESGLOSE_LOTE_MARCA_REGISTRO.
 */
const assertLineCatalogs = async (tx, lines, productsById) => {
  const rows = lines.map((l) => l.data);
  const catalogs = [
    { model: "tbl_brands", column: "bra_id", message: (code) => `La marca de ${code} no está disponible.` },
    { model: "tbl_laboratories", column: "lab_id", message: (code) => `El laboratorio de ${code} no está disponible.` },
  ];
  for (const { model, column, message } of catalogs) {
    const ids = [...new Set(rows.map((r) => r[column]).filter(Boolean))];
    if (!ids.length) continue;
    const found = await tx[model].findMany({ where: { [column]: { in: ids }, sta_id: { not: DELETED_STATUS } }, select: { [column]: true } });
    const available = new Set(found.map((r) => r[column]));
    const missing = rows.find((r) => r[column] && !available.has(r[column]));
    if (missing) throw httpError(400, message(productsById.get(missing.prd_id)?.prd_code ?? `#${missing.prd_id}`));
  }
};

const assertInvoiceAvailable = async (tx, header, exceptId) => {
  const duplicate = await tx.tbl_purchases.findFirst({
    where: {
      sup_id: header.sup_id,
      pur_invoice_number: header.pur_invoice_number,
      sta_id: { not: DELETED_STATUS },
      pur_state: { not: STATES.CANCELLED },
      ...(exceptId ? { pur_id: { not: exceptId } } : {}),
    },
    select: { pur_id: true },
  });
  if (duplicate) throw httpError(409, MESSAGES.duplicateInvoice, { purId: duplicate.pur_id, number: purchaseNumber(duplicate.pur_id) });
};

/** Crea las líneas (una a una: los seriales necesitan el id de su línea). */
const createLines = async (tx, purId, lines) => {
  for (const line of lines) {
    await tx.tbl_purchase_lines.create({
      data: {
        ...line.data,
        pur_id: purId,
        ...(line.serials.length ? { tbl_purchase_line_serials: { create: line.serials.map((pls_serial) => ({ pls_serial })) } } : {}),
      },
    });
  }
};

const auditView = (header, totals, lineRows, productsById) => ({
  ...header,
  pur_invoice_date: dateText(header.pur_invoice_date),
  pur_discount_percent: percentText(header.pur_discount_percent ?? 0),
  pur_subtotal: moneyText(totals.pur_subtotal),
  pur_discount: moneyText(totals.pur_discount ?? 0),
  pur_vat: moneyText(totals.pur_vat),
  pur_total: moneyText(totals.pur_total),
  lines: linesText(lineRows, productsById),
});

const idempotencyTarget = {
  model: "tbl_purchases",
  keyField: "pur_idempotency_key",
  hashField: "pur_idempotency_hash",
  ownerField: "pur_create_by",
  replay: (row) => ({ message: MESSAGES.created, purId: row.pur_id, number: purchaseNumber(row.pur_id) }),
};

const lineProductIds = (lines) => [...new Set((lines ?? []).map((l) => l.prdId))];

/**
 * Sin admin.products.editPrice, las líneas conservan el precio nuevo que el borrador ya tenía para su
 * producto (lo fijó otro usuario); enviar uno da 403 (SPEC_PRECIO_GANANCIA).
 */
const keepStoredPrices = (inputLines, storedLines) => {
  const stored = new Map();
  for (const line of storedLines) {
    if (line.pul_new_sale_price !== null && !stored.has(line.prd_id)) {
      stored.set(line.prd_id, { newSalePrice: moneyText(line.pul_new_sale_price), newProfitPercent: percentText(line.pul_new_profit_percent) });
    }
  }
  return (inputLines ?? []).map((line) => ({ ...line, ...(stored.get(line.prdId) ?? { newSalePrice: null, newProfitPercent: null }) }));
};

/** Crea (purId 0 o ausente) o edita un borrador. Las líneas se reemplazan enteras. */
/**
 * Memoria del lector de facturas (DESGLOSE_LECTURA_FOTO, tarea 5): cómo llama el proveedor a cada producto
 * y su equivalencia de unidades. Se aprende al guardar la compra revisada, dentro de su transacción y con
 * PROVEEDOR y PRODUCTO ya bloqueados; la última corrección reemplaza la anterior. Solo las líneas que
 * vienen de la factura traen `source`.
 */
const learnAliases = async (tx, supId, lines, ctx) => {
  const latest = new Map();
  for (const line of lines) {
    const source = line.source;
    if (source?.key && source.description) latest.set(source.key, { prdId: line.prdId, source });
  }
  for (const [key, { prdId, source }] of latest) {
    const values = { prd_id: prdId, spa_description: source.description, spa_invoice_units: source.invoiceUnits ?? 1, spa_product_units: source.productUnits ?? 1, spa_update_by: ctx.useId };
    await tx.tbl_supplier_product_aliases.upsert({
      where: { sup_id_spa_key: { sup_id: supId, spa_key: key } },
      create: { sup_id: supId, spa_key: key, ...values, spa_create_by: ctx.useId },
      update: values,
    });
  }
};

export const savePurchase = async ({ purId, input, canEditPrice = false, ctx, idempotencyKey }) => {
  if (!canEditPrice && linesSetPrices(input.lines)) throw httpError(403, PRICE_MESSAGES.forbidden);
  const header = resolveHeader(input);
  const productIds = lineProductIds(input.lines);
  const locks = { PROVEEDOR: header.sup_id, ...(productIds.length ? { PRODUCTO: productIds } : {}) };

  if (!purId) {
    // Factura que llegó por correo (SPEC_FACTURAS_CORREO): se bloquea primero y, con la compra creada, queda
    // registrada en la misma transacción.
    const createLocks = input.rinId ? { FACTURA_RECIBIDA: input.rinId, ...locks } : locks;
    return runIdempotent({
      target: idempotencyTarget,
      key: idempotencyKey,
      ownerId: ctx.useId,
      payload: input,
      execute: (idempotencyData) =>
        withLockedTransaction(createLocks, async (tx) => {
          if (input.rinId) await assertInvoicePending(tx, input.rinId);
          const productsById = await assertReferences(tx, header, productIds, null);
          const { lines, totals } = resolveLines(input.lines, productsById, header.pur_discount_percent);
          await assertLineCatalogs(tx, lines, productsById);
          await assertInvoiceAvailable(tx, header, 0);
          const created = await tx.tbl_purchases.create({
            data: { ...header, ...totals, ...idempotencyData, pur_state: STATES.DRAFT, sta_id: ACTIVE_STATUS, pur_create_by: ctx.useId, pur_update_by: ctx.useId },
            select: { pur_id: true },
          });
          await createLines(tx, created.pur_id, lines);
          await learnAliases(tx, header.sup_id, input.lines, ctx);
          if (input.rinId) await markInvoiceRegistered(tx, { rinId: input.rinId, purId: created.pur_id, ctx });
          const lineRows = lines.map((l) => ({ ...l.data, serials: l.serials }));
          await writeAudit(tx, {
            entity: AUDIT_ENTITIES.PURCHASE,
            recordId: created.pur_id,
            operation: AUDIT_OPERATIONS.CREATE,
            ctx,
            changes: diffFields({}, { ...auditView(header, totals, lineRows, productsById), pur_state: STATES.DRAFT }, AUDITED_FIELDS),
          });
          return { message: MESSAGES.created, purId: created.pur_id, number: purchaseNumber(created.pur_id) };
        }),
    });
  }

  return withLockedTransaction(
    { COMPRA: purId, ...locks },
    async (tx) => {
      const before = await tx.tbl_purchases.findUnique({
        where: { pur_id: purId },
        include: { tbl_purchase_lines: { orderBy: { pul_order: "asc" }, include: { tbl_purchase_line_serials: true } } },
      });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
      assertStateAllows(before.pur_state, "edit");
      const productsById = await assertReferences(tx, header, productIds, before);
      const inputLines = canEditPrice ? input.lines : keepStoredPrices(input.lines, before.tbl_purchase_lines);
      const { lines, totals } = resolveLines(inputLines, productsById, header.pur_discount_percent);
      await assertLineCatalogs(tx, lines, productsById);
      await assertInvoiceAvailable(tx, header, purId);
      // Con pagos vigentes, el borrador conserva su proveedor y cubre lo pagado (SPEC_PAGOS_PROVEEDORES).
      await assertPaymentsFit(tx, { purId, supplierChanged: before.sup_id !== header.sup_id, total: totals.pur_total });

      const oldLineIds = before.tbl_purchase_lines.map((l) => l.pul_id);
      if (oldLineIds.length) {
        await tx.tbl_purchase_line_serials.deleteMany({ where: { pul_id: { in: oldLineIds } } });
        await tx.tbl_purchase_lines.deleteMany({ where: { pur_id: purId } });
      }
      await tx.tbl_purchases.update({ where: { pur_id: purId }, data: { ...header, ...totals, pur_update_by: ctx.useId } });
      await createLines(tx, purId, lines);
      await learnAliases(tx, header.sup_id, input.lines, ctx);

      const oldProducts = await tx.tbl_products.findMany({ where: { prd_id: { in: before.tbl_purchase_lines.map((l) => l.prd_id) } }, select: PRODUCT_FIELDS });
      const allProducts = new Map([...oldProducts.map((p) => [p.prd_id, p]), ...productsById]);
      const changes = diffFields(
        auditView(before, before, before.tbl_purchase_lines, allProducts),
        auditView(header, totals, lines.map((l) => ({ ...l.data, serials: l.serials })), allProducts),
        AUDITED_FIELDS
      );
      if (changes.length) await writeAudit(tx, { entity: AUDIT_ENTITIES.PURCHASE, recordId: purId, operation: AUDIT_OPERATIONS.UPDATE, ctx, changes });
      return { message: MESSAGES.updated, purId, number: purchaseNumber(purId) };
    },
    { idempotent: true }
  );
};

/** Eliminar un borrador (lógico). Una compra confirmada se anula, no se elimina. */
export const deletePurchase = ({ purId, ctx }) =>
  withLockedTransaction({ COMPRA: purId }, async (tx) => {
    const before = await tx.tbl_purchases.findUnique({ where: { pur_id: purId } });
    if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
    assertStateAllows(before.pur_state, "delete");
    await assertNoPayments(tx, purId);
    await tx.tbl_purchases.update({
      where: { pur_id: purId },
      data: { sta_id: DELETED_STATUS, pur_delete_by: ctx.useId, pur_delete_at: new Date(), pur_update_by: ctx.useId },
    });
    await writeAudit(tx, { entity: AUDIT_ENTITIES.PURCHASE, recordId: purId, operation: AUDIT_OPERATIONS.DELETE, ctx, changes: diffFields(before, { sta_id: DELETED_STATUS }, AUDITED_FIELDS) });
    return { message: MESSAGES.deleted };
  });

// — Transiciones —

const TRANSITION_MESSAGES = Object.freeze({ confirm: "Compra confirmada: la mercancía entró al inventario.", cancel: "Compra anulada: sus unidades salieron del inventario." });

const historyTarget = {
  model: "tbl_purchase_status_history",
  keyField: "psh_idempotency_key",
  hashField: "psh_idempotency_hash",
  ownerField: "psh_create_by",
  replay: (row) => ({ message: TRANSITION_MESSAGES[row.psh_action], purId: row.pur_id, state: row.psh_to_state }),
};

/** Proveedor y productos del documento, leídos antes del bloqueo para saber qué bloquear. */
const lockTargets = async (purId) => {
  const row = await prisma.tbl_purchases.findFirst({
    where: { pur_id: purId, sta_id: { not: DELETED_STATUS } },
    select: { sup_id: true, tbl_purchase_lines: { select: { prd_id: true } } },
  });
  if (!row) throw notFound(MESSAGES.notFound);
  return { supId: row.sup_id, productIds: [...new Set(row.tbl_purchase_lines.map((l) => l.prd_id))].sort((a, b) => a - b) };
};

const sameIds = (a, b) => a.length === b.length && [...a].sort((x, y) => x - y).every((id, i) => id === [...b].sort((x, y) => x - y)[i]);

/** Lee la compra bajo bloqueo y verifica que proveedor y productos sean los que se bloquearon. */
const loadLocked = async (tx, purId, targets) => {
  const row = await tx.tbl_purchases.findUnique({
    where: { pur_id: purId },
    include: { tbl_purchase_lines: { orderBy: { pul_order: "asc" }, include: { tbl_purchase_line_serials: { orderBy: { pls_id: "asc" } } } } },
  });
  if (!row || row.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
  const productIds = [...new Set(row.tbl_purchase_lines.map((l) => l.prd_id))];
  if (row.sup_id !== targets.supId || !sameIds(productIds, targets.productIds)) throw httpError(409, MESSAGES.changedWhileLocking);
  return row;
};

const productsOf = async (tx, ids) => new Map((await tx.tbl_products.findMany({ where: { prd_id: { in: ids } }, select: PRODUCT_FIELDS })).map((p) => [p.prd_id, p]));

/**
 * Último costo por proveedor: la línea de mayor orden de cada producto, si la fecha de pago no es más vieja
 * que la guardada. Guarda el costo antes de descuentos y el % de descuento del producto.
 */
const updateSupplierCosts = async (tx, purchase, ctx) => {
  const lastLineByProduct = new Map();
  for (const line of purchase.tbl_purchase_lines) lastLineByProduct.set(line.prd_id, line);
  for (const line of lastLineByProduct.values()) {
    const data = {
      spr_last_unit_cost: line.pul_unit_cost,
      spr_last_discount_percent: line.pul_discount_percent,
      spr_last_vat_rate: line.pul_vat_rate,
      spr_last_invoice_date: purchase.pur_invoice_date,
      pur_id: purchase.pur_id,
      spr_update_by: ctx.useId,
    };
    const current = await tx.tbl_supplier_products.findFirst({ where: { sup_id: purchase.sup_id, prd_id: line.prd_id } });
    if (!current) await tx.tbl_supplier_products.create({ data: { sup_id: purchase.sup_id, prd_id: line.prd_id, ...data } });
    else if (current.spr_last_invoice_date <= purchase.pur_invoice_date) await tx.tbl_supplier_products.update({ where: { spr_id: current.spr_id }, data });
  }
};

/** Al anular: si el costo guardado venía de esta compra, se toma el de la última compra confirmada restante. */
const recalculateSupplierCosts = async (tx, purchase, ctx) => {
  for (const prdId of new Set(purchase.tbl_purchase_lines.map((l) => l.prd_id))) {
    const current = await tx.tbl_supplier_products.findFirst({ where: { sup_id: purchase.sup_id, prd_id: prdId } });
    if (!current || current.pur_id !== purchase.pur_id) continue;
    const previous = await tx.tbl_purchase_lines.findFirst({
      where: { prd_id: prdId, tbl_purchases: { sup_id: purchase.sup_id, pur_state: STATES.CONFIRMED, pur_id: { not: purchase.pur_id }, sta_id: { not: DELETED_STATUS } } },
      orderBy: [{ tbl_purchases: { pur_invoice_date: "desc" } }, { pur_id: "desc" }, { pul_order: "desc" }],
      select: { pul_unit_cost: true, pul_discount_percent: true, pul_vat_rate: true, pur_id: true, tbl_purchases: { select: { pur_invoice_date: true } } },
    });
    if (!previous) {
      await tx.tbl_supplier_products.deleteMany({ where: { spr_id: current.spr_id } });
      continue;
    }
    await tx.tbl_supplier_products.update({
      where: { spr_id: current.spr_id },
      data: {
        spr_last_unit_cost: previous.pul_unit_cost,
        spr_last_discount_percent: previous.pul_discount_percent,
        spr_last_vat_rate: previous.pul_vat_rate,
        spr_last_invoice_date: previous.tbl_purchases.pur_invoice_date,
        pur_id: previous.pur_id,
        spr_update_by: ctx.useId,
      },
    });
  }
};

const unitsOf = (lines) => lines.reduce((acc, line) => acc + line.pul_quantity, 0);

/**
 * Confirmar: la mercancía entra al inventario. Por línea, el lote (creado si no existe), el movimiento
 * de entrada y los seriales; después el costo por proveedor, el estado, el historial y la bitácora.
 */
export const confirmPurchase = async ({ purId, ctx, idempotencyKey }) => {
  const targets = await lockTargets(purId);
  return runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { purId, action: "confirm" },
    execute: (idempotencyData) =>
      withLockedTransaction(
        { COMPRA: purId, PROVEEDOR: targets.supId, ...(targets.productIds.length ? { PRODUCTO: targets.productIds } : {}) },
        async (tx) => {
          const purchase = await loadLocked(tx, purId, targets);
          const rule = assertTransition("confirm", purchase.pur_state);
          const supplier = await tx.tbl_suppliers.findUnique({ where: { sup_id: purchase.sup_id }, select: { sta_id: true } });
          if (!supplier || supplier.sta_id === DELETED_STATUS) throw httpError(400, MESSAGES.supplierUnavailable);
          const productsById = await productsOf(tx, targets.productIds);
          for (const product of productsById.values()) {
            if (product.sta_id === DELETED_STATUS) throw httpError(400, `El producto ${product.prd_code} fue eliminado. Quítalo de la compra.`);
          }
          assertReadyToConfirm(purchase.tbl_purchase_lines, productsById);

          for (const line of purchase.tbl_purchase_lines) {
            const product = productsById.get(line.prd_id);
            const lot = await obtainLot(tx, {
              product,
              lotNumber: product.prd_tracks_lot ? line.pul_lot_number : null,
              expiryDate: product.prd_tracks_expiry ? line.pul_expiry_date : null,
              brandId: line.bra_id,
              laboratoryId: line.lab_id,
              sanitaryRegistration: line.pul_sanitary_registration,
              purId,
              ctx,
            });
            await addMovement(tx, { lotId: lot.lot_id, type: MOVEMENT_TYPES.PURCHASE, quantity: line.pul_quantity, unitCost: line.pul_net_unit_cost, purId, pulId: line.pul_id, ctx });
            const serials = line.tbl_purchase_line_serials.map((s) => s.pls_serial);
            await addSerials(tx, { product, lotId: lot.lot_id, pulId: line.pul_id, serials, ctx });
          }
          await updateSupplierCosts(tx, purchase, ctx);
          // El precio y el porcentaje nuevos pasan al producto (SPEC_PRECIO_GANANCIA, INV-P1), con bitácora.
          const pricesUpdated = await applySalePrices(
            tx,
            purchase.tbl_purchase_lines
              .filter((line) => line.pul_new_sale_price !== null && line.pul_new_sale_price !== undefined)
              .map((line) => ({ prdId: line.prd_id, price: line.pul_new_sale_price, percent: line.pul_new_profit_percent ?? null })),
            ctx
          );

          await tx.tbl_purchases.update({ where: { pur_id: purId }, data: { pur_state: rule.to, pur_confirmed_at: new Date(), pur_update_by: ctx.useId } });
          await tx.tbl_purchase_status_history.create({ data: { ...historyRow({ purId, action: "confirm", from: purchase.pur_state, ctx }), ...idempotencyData } });
          await writeAudit(tx, {
            entity: AUDIT_ENTITIES.PURCHASE,
            recordId: purId,
            operation: AUDIT_OPERATIONS.CONFIRM,
            ctx,
            changes: [
              { field: "pur_state", oldValue: purchase.pur_state, newValue: rule.to },
              { field: "lines", oldValue: null, newValue: linesText(purchase.tbl_purchase_lines, productsById) },
              { field: "pur_total", oldValue: null, newValue: moneyText(purchase.pur_total) },
            ],
          });
          return { message: TRANSITION_MESSAGES.confirm, purId, state: rule.to, units: unitsOf(purchase.tbl_purchase_lines), pricesUpdated };
        }
      ),
  });
};

/** Etiqueta del lote para los mensajes: "del lote L1 de 35" o "del producto 35". */
const lotLabel = (lot, product) => (lot.lot_number ? `del lote ${lot.lot_number} de ${product.prd_code}` : `del producto ${product.prd_code}`);

/**
 * Anular: sus unidades salen del inventario si todavía están (INV-I1), sus seriales se anulan y el
 * costo por proveedor se recalcula. Exige un motivo del catálogo (y la observación si es "Otro").
 */
export const cancelPurchase = async ({ purId, trrId, observation, ctx, idempotencyKey }) => {
  const reason = transitionReasonById(trrId);
  if (!reason || reason.scope !== REASON_SCOPES.PURCHASE_CANCEL) throw httpError(400, MESSAGES.reasonRequired);
  if (reason.requiresObservation && !observation) throw httpError(400, MESSAGES.observationRequired);

  const targets = await lockTargets(purId);
  const entriesBefore = await prisma.tbl_inventory_movements.findMany({ where: { pur_id: purId, mov_type: MOVEMENT_TYPES.PURCHASE }, select: { lot_id: true } });
  const lotIds = [...new Set(entriesBefore.map((e) => e.lot_id))];
  let notifications = [];

  const result = await runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { purId, action: "cancel", trrId, observation: observation || null },
    execute: (idempotencyData) =>
      withLockedTransaction(
        {
          COMPRA: purId,
          PROVEEDOR: targets.supId,
          ...(targets.productIds.length ? { PRODUCTO: targets.productIds } : {}),
          ...(lotIds.length ? { LOTE: lotIds } : {}),
        },
        async (tx) => {
          const purchase = await loadLocked(tx, purId, targets);
          const rule = assertTransition("cancel", purchase.pur_state);
          await assertNoPayments(tx, purId);
          const entries = await tx.tbl_inventory_movements.findMany({
            where: { pur_id: purId, mov_type: MOVEMENT_TYPES.PURCHASE },
            select: { lot_id: true, mov_quantity: true, mov_unit_cost: true, pul_id: true, tbl_inventory_lots: { select: { lot_number: true, prd_id: true } } },
          });
          if (!sameIds([...new Set(entries.map((e) => e.lot_id))], lotIds)) throw httpError(409, MESSAGES.changedWhileLocking);
          const productsById = await productsOf(tx, targets.productIds);

          await reverseEntries(tx, {
            entries: entries.map((e) => ({ ...e, label: lotLabel(e.tbl_inventory_lots, productsById.get(e.tbl_inventory_lots.prd_id)) })),
            type: MOVEMENT_TYPES.PURCHASE_CANCEL,
            purId,
            pulIds: purchase.tbl_purchase_lines.map((l) => l.pul_id),
            ctx,
          });
          // Retirar lo que entró puede dejar un producto en su mínimo (SPEC_NOTIFICACIONES, etapa E).
          notifications = await notifyLowStockCrossings(tx, removedByProduct(entries.map((e) => ({ prdId: e.tbl_inventory_lots.prd_id, quantity: e.mov_quantity }))));
          await recalculateSupplierCosts(tx, purchase, ctx);

          await tx.tbl_purchases.update({ where: { pur_id: purId }, data: { pur_state: rule.to, pur_update_by: ctx.useId } });
          await tx.tbl_purchase_status_history.create({
            data: { ...historyRow({ purId, action: "cancel", from: purchase.pur_state, ctx, trrId: reason.id, observation }), ...idempotencyData },
          });
          await writeAudit(tx, {
            entity: AUDIT_ENTITIES.PURCHASE,
            recordId: purId,
            operation: AUDIT_OPERATIONS.CANCEL,
            ctx,
            changes: [
              { field: "pur_state", oldValue: purchase.pur_state, newValue: rule.to },
              { field: "reason", oldValue: null, newValue: observation ? `${reason.name}: ${observation}` : reason.name },
              { field: "lines", oldValue: linesText(purchase.tbl_purchase_lines, productsById), newValue: null },
            ],
          });
          return { message: TRANSITION_MESSAGES.cancel, purId, state: rule.to };
        }
      ),
  });
  publishNotifications(notifications);
  return result;
};

