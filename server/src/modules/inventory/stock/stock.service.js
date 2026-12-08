// Existencias por lote y kardex (docs/specs/SPEC_COMPRAS.md, "Inventario"). Solo lectura: las
// escrituras las hacen los documentos con stockLedger.js. La existencia es la suma de los movimientos
// (INV-I1); el listado se arma en memoria sobre los lotes que dejan pasar los filtros de producto,
// porque la existencia y el aviso de vencimiento son calculados (DESGLOSE_COMPRAS; deuda si crece).
import { prisma } from "../../../common/configs/prismaClient.js";
import { productTypeById } from "../../../common/constants/productTypes.constants.js";
import { SETTINGS } from "../../../common/constants/settings.constants.js";
import { findExportRows, renderExport } from "../../../common/services/export.service.js";
import { facetOptions } from "../../../common/utils/facets.utils.js";
import { moneyText } from "../../../common/utils/money.utils.js";
import { parseBarcode } from "../../../common/utils/barcode.utils.js";
import { idFilter, resolvePagination } from "../../../common/utils/pagination.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { notFound } from "../../../common/utils/httpError.utils.js";
import { getSettingValue } from "../../app/settings/settings.service.js";
import { documentNumber } from "../../billing/documents/documentsTerms.js";
import { MOVEMENT_NAMES, MOVEMENT_TYPES, stockByLot } from "./stockLedger.js";
import { LOT_IDENTITY_SELECT, lotIdentity, PRODUCT_IDENTITY_SELECT } from "./lotIdentity.js";

export const EXPIRY_STATES = Object.freeze({ EXPIRED: "EXPIRED", EXPIRING: "EXPIRING", OK: "OK", NO_EXPIRY: "NO_EXPIRY" });
export const EXPIRY_NAMES = Object.freeze({ EXPIRED: "Vencido", EXPIRING: "Por vencer", OK: "Vigente", NO_EXPIRY: "Sin vencimiento" });
export const STOCK_FILTERS = Object.freeze({ IN: "IN", OUT: "OUT" });
const STOCK_FILTER_NAMES = Object.freeze({ IN: "Con existencia", OUT: "Sin existencia" });
/** Existencia total del producto frente a su mínimo (SPEC_NOTIFICACIONES, etapa E). Sin mínimo: ninguno. */
export const LEVEL_FILTERS = Object.freeze({ LOW: "LOW", OK: "OK" });
const LEVEL_NAMES = Object.freeze({ LOW: "Bajo el mínimo", OK: "Sobre el mínimo" });

/** "LOW" si la existencia total está en el mínimo o por debajo, "OK" si está por encima, null sin mínimo. */
export const stockLevel = (productStock, minStock) => {
  if (minStock === null || minStock === undefined) return null;
  return productStock <= minStock ? LEVEL_FILTERS.LOW : LEVEL_FILTERS.OK;
};

const dateText = (value) => (value ? value.toISOString().slice(0, 10) : null);

/** "AAAA-MM-DD" de hoy más `months` meses (UTC, DEC-009). */
export const addMonthsText = (today, months) => {
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
};

/** Estado del vencimiento de un lote frente a hoy y al umbral de aviso. */
export const expiryState = (expiry, today, warningLimit) => {
  if (!expiry) return EXPIRY_STATES.NO_EXPIRY;
  if (expiry < today) return EXPIRY_STATES.EXPIRED;
  if (expiry <= warningLimit) return EXPIRY_STATES.EXPIRING;
  return EXPIRY_STATES.OK;
};

const LOT_SELECT = Object.freeze({
  lot_id: true,
  lot_number: true,
  lot_expiry_date: true,
  prd_id: true,
  ...LOT_IDENTITY_SELECT,
  tbl_products: {
    select: {
      ...PRODUCT_IDENTITY_SELECT,
      prd_code: true,
      prd_name: true,
      pty_id: true,
      cat_id: true,
      prd_tracks_lot: true,
      prd_cold_chain: true,
      prd_min_stock: true,
      tbl_categories: { select: { cat_name: true } },
      sale_unit_presentation: { select: { prs_name: true } },
    },
  },
});

/** Filtro de producto: código o nombre que contienen el texto, o el código de barras leído. */
const productTextFilter = (text) => {
  const value = typeof text === "string" ? text.trim() : "";
  if (!value) return null;
  const barcode = parseBarcode(value).code;
  return {
    OR: [
      { prd_code: { contains: value } },
      { prd_name: { contains: value } },
      ...(barcode ? [{ tbl_product_barcodes: { some: { pbc_code: barcode } } }] : []),
    ],
  };
};

const lotWhere = ({ product, prdId }) => {
  const productConditions = [productTextFilter(product), idFilter("prd_id", prdId)].filter(Boolean);
  return productConditions.length ? { tbl_products: { AND: productConditions } } : {};
};

/** Último costo de entrada de cada lote. */
const lastCostByLot = async (lotIds) => {
  if (!lotIds.length) return new Map();
  const rows = await prisma.tbl_inventory_movements.findMany({
    where: { lot_id: { in: lotIds }, mov_type: MOVEMENT_TYPES.PURCHASE },
    orderBy: { mov_id: "desc" },
    distinct: ["lot_id"],
    select: { lot_id: true, mov_unit_cost: true },
  });
  return new Map(rows.map((r) => [r.lot_id, r.mov_unit_cost]));
};

/** Todas las filas (lotes) con su existencia y aviso, antes de los filtros calculados. */
const loadRows = async (filters) => {
  const lots = await prisma.tbl_inventory_lots.findMany({ where: lotWhere(filters), select: LOT_SELECT });
  const ids = lots.map((l) => l.lot_id);
  const [stock, costs, months] = await Promise.all([stockByLot(prisma, ids), lastCostByLot(ids), getSettingValue(SETTINGS.EXPIRY_WARNING_MONTHS.key)]);
  const today = new Date().toISOString().slice(0, 10);
  const warningLimit = addMonthsText(today, Number.parseInt(months, 10));
  // Los filtros de la consulta son de producto: llegan todos los lotes de cada producto y la suma es su total.
  const productStock = new Map();
  for (const lot of lots) productStock.set(lot.prd_id, (productStock.get(lot.prd_id) ?? 0) + (stock.get(lot.lot_id) ?? 0));
  return lots.map((lot) => {
    const product = lot.tbl_products;
    const expiry = dateText(lot.lot_expiry_date);
    const state = expiryState(expiry, today, warningLimit);
    return {
      lotId: lot.lot_id,
      prdId: lot.prd_id,
      productCode: product.prd_code,
      productName: product.prd_name,
      ptyId: product.pty_id,
      typeName: productTypeById(product.pty_id)?.name ?? null,
      catId: product.cat_id,
      categoryName: product.tbl_categories?.cat_name ?? null,
      saleUnitName: product.sale_unit_presentation?.prs_name ?? null,
      coldChain: product.prd_cold_chain,
      lotNumber: lot.lot_number,
      expiryDate: expiry,
      // Marca, laboratorio y registro del lote (DESGLOSE_LOTE_MARCA_REGISTRO).
      ...lotIdentity(lot, product),
      expiryState: state,
      expiryName: EXPIRY_NAMES[state],
      quantity: stock.get(lot.lot_id) ?? 0,
      productStock: productStock.get(lot.prd_id),
      minStock: product.prd_min_stock,
      level: stockLevel(productStock.get(lot.prd_id), product.prd_min_stock),
      lastUnitCost: moneyText(costs.get(lot.lot_id) ?? null),
    };
  });
};

const MATCHERS = Object.freeze({
  ptyId: (row, value) => row.ptyId === value,
  catId: (row, value) => row.catId === value,
  expiry: (row, value) => row.expiryState === value,
  stock: (row, value) => (value === STOCK_FILTERS.IN ? row.quantity > 0 : row.quantity <= 0),
  level: (row, value) => row.level === value,
});

/** Aplica los filtros calculados, menos los indicados (para las opciones de cada desplegable). */
const applyFilters = (rows, filters, except = []) =>
  rows.filter((row) => Object.entries(MATCHERS).every(([key, matches]) => except.includes(key) || !filters[key] || matches(row, filters[key])));

const SORTERS = Object.freeze({
  product: (a, b) => a.productCode.localeCompare(b.productCode, "es") || (a.expiryDate ?? "9").localeCompare(b.expiryDate ?? "9"),
  expiry: (a, b) => (a.expiryDate ?? "9999").localeCompare(b.expiryDate ?? "9999") || a.productCode.localeCompare(b.productCode, "es"),
  quantity: (a, b) => a.quantity - b.quantity || a.productCode.localeCompare(b.productCode, "es"),
});

const sortRows = (rows, sortField, sortOrder) => {
  const sorter = SORTERS[sortField] ?? SORTERS.expiry;
  const direction = Number(sortOrder) === -1 ? -1 : 1;
  return [...rows].sort((a, b) => direction * sorter(a, b));
};

// Sin filtro de existencia se ven todos los lotes; la pantalla abre con "Con existencia".
const withDefaults = (filters) => ({ ...filters, stock: filters.stock || null });

export const paginationStock = async ({ first, rows, page, limit, sortField, sortOrder, ...input }) => {
  const filters = withDefaults(input);
  const all = sortRows(applyFilters(await loadRows(filters), filters), sortField, sortOrder);
  const { skip, take, page: current } = resolvePagination({ first, rows, page, limit });
  return {
    results: all.slice(skip, skip + take),
    total: all.length,
    page: current,
    limit: take,
    totalPages: Math.ceil(all.length / take),
    units: all.reduce((acc, row) => acc + row.quantity, 0),
  };
};

/** Desplegables según los datos (DEC-040): tipo, categoría, vencimiento y existencia. */
export const getStockFilterOptions = async ({ first, rows, page, limit, sortField, sortOrder, ...input }) => {
  const filters = withDefaults(input);
  const all = await loadRows(filters);
  const counts = (key, valueOf) => {
    const map = new Map();
    for (const row of applyFilters(all, filters, [key])) {
      const value = valueOf(row);
      if (value !== null && value !== undefined) map.set(value, (map.get(value) ?? 0) + 1);
    }
    return map;
  };
  const categoryNames = new Map(all.map((r) => [r.catId, r.categoryName]));
  return {
    ptyId: facetOptions(counts("ptyId", (r) => r.ptyId), (id) => productTypeById(id)?.name, filters.ptyId),
    catId: facetOptions(counts("catId", (r) => r.catId), (id) => categoryNames.get(id), filters.catId),
    expiry: facetOptions(counts("expiry", (r) => r.expiryState), (state) => EXPIRY_NAMES[state], filters.expiry),
    stock: facetOptions(counts("stock", (r) => (r.quantity > 0 ? STOCK_FILTERS.IN : STOCK_FILTERS.OUT)), (key) => STOCK_FILTER_NAMES[key], filters.stock),
    level: facetOptions(counts("level", (r) => r.level), (key) => LEVEL_NAMES[key], filters.level),
  };
};

const EXPORT_COLUMNS = Object.freeze([
  { header: "Código", key: "productCode", width: 12 },
  { header: "Producto", key: "productName", width: 36, wrap: true },
  { header: "Tipo", key: "typeName", width: 16 },
  { header: "Categoría", key: "categoryName", width: 18 },
  { header: "Lote", key: "lotNumber", width: 14 },
  { header: "Vencimiento", key: "expiryDate", width: 12 },
  { header: "Aviso", key: "expiryName", width: 14 },
  { header: "Marca", key: "brandName", width: 16, wrap: true },
  { header: "Laboratorio", key: "laboratoryName", width: 16, wrap: true },
  { header: "Registro sanitario", key: "sanitaryRegistration", width: 20, wrap: true },
  { header: "Cantidad", key: "quantity", width: 10 },
  { header: "Unidad", key: "saleUnitName", width: 12 },
  { header: "Último costo", key: "lastUnitCost", width: 14, type: "money" },
]);

export const exportStock = async ({ format, first, rows, page, limit, sortField, sortOrder, ...input }) => {
  const filters = withDefaults(input);
  const all = sortRows(applyFilters(await loadRows(filters), filters), sortField, sortOrder);
  // findExportRows aplica el tope y el aviso de reporte vacío sobre las filas ya calculadas.
  const found = await findExportRows({ findMany: async () => all, count: async () => all.length }, { where: {} });
  const described = [
    ["Producto", input.product],
    ["Tipo", filters.ptyId ? productTypeById(filters.ptyId)?.name : null],
    ["Vencimiento", filters.expiry ? EXPIRY_NAMES[filters.expiry] : null],
    ["Existencia", filters.stock ? STOCK_FILTER_NAMES[filters.stock] : "Todos"],
    ["Mínimo", filters.level ? LEVEL_NAMES[filters.level] : null],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => ({ label, value: String(value) }));
  return renderExport({ format, title: "Existencias", columns: EXPORT_COLUMNS, rows: found, filters: described });
};

/** Documento que originó el movimiento: "C-000012 · FV-001" (compra), "V-000034" (venta) o "NC-3" (devolución). */
const movementDocument = (m) => {
  if (m.pur_id) return `C-${String(m.pur_id).padStart(6, "0")} · ${m.tbl_purchases?.pur_invoice_number ?? ""}`;
  if (m.bdo_id) return documentNumber(m.tbl_billing_documents?.bdo_type, m.tbl_billing_documents?.bdo_number);
  if (m.sal_id) return `V-${String(m.sal_id).padStart(6, "0")}`;
  return null;
};

/** Kardex de un lote: entradas y salidas con el saldo después de cada una. */
export const getLotMovements = async (lotId) => {
  const lot = await prisma.tbl_inventory_lots.findUnique({ where: { lot_id: lotId }, select: LOT_SELECT });
  if (!lot) throw notFound("No se encontró el lote.");
  const movements = await prisma.tbl_inventory_movements.findMany({
    where: { lot_id: lotId },
    orderBy: { mov_id: "asc" },
    select: {
      mov_id: true,
      mov_type: true,
      mov_quantity: true,
      mov_unit_cost: true,
      mov_create_at: true,
      pur_id: true,
      tbl_users: USER_NAME_SELECT,
      tbl_purchases: { select: { pur_invoice_number: true, tbl_suppliers: { select: { sup_business_name: true } } } },
      sal_id: true,
      tbl_sales: { select: { tbl_customers: { select: { cus_business_name: true } } } },
      bdo_id: true,
      tbl_billing_documents: { select: { bdo_type: true, bdo_number: true, sal_id: true, bdo_customer_snapshot: true } },
    },
  });
  let balance = 0;
  const rows = movements.map((m) => {
    balance += m.mov_quantity;
    return {
      movId: m.mov_id,
      type: m.mov_type,
      typeName: MOVEMENT_NAMES[m.mov_type] ?? m.mov_type,
      quantity: m.mov_quantity,
      balance,
      unitCost: moneyText(m.mov_unit_cost),
      purId: m.pur_id,
      salId: m.sal_id,
      document: movementDocument(m),
      supplierName: m.tbl_purchases?.tbl_suppliers?.sup_business_name ?? null,
      // Trazabilidad hacia el cliente: a quién se le despachó el lote (SPEC_VENTAS).
      customerName: m.tbl_sales?.tbl_customers?.cus_business_name ?? m.tbl_billing_documents?.bdo_customer_snapshot?.businessName ?? null,
      bdoId: m.bdo_id ?? null,
      createdAt: m.mov_create_at,
      createdByName: userFullName(m.tbl_users),
    };
  });
  return {
    lotId: lot.lot_id,
    productCode: lot.tbl_products.prd_code,
    productName: lot.tbl_products.prd_name,
    lotNumber: lot.lot_number,
    expiryDate: dateText(lot.lot_expiry_date),
    quantity: balance,
    movements: rows.reverse(),
  };
};
