// Ventas: workflow con operación entre módulos (docs/specs/SPEC_VENTAS.md; WORKFLOW_STANDARD,
// CROSS_MODULE_OPERATION). Las reglas puras están en salesTerms.js; las salidas del inventario, en
// inventory/stock/stockLedger.js, que recibe el tx de esta transacción.
//
// Orden de bloqueo (ADR-0004): VENTA → CLIENTE → PRODUCTO → LOTE. Los ids que se bloquean se leen
// antes del bloqueo y se verifican bajo bloqueo; si cambiaron, 409 para reintentar (STATE_MACHINE,
// "El id del padre").
import { prisma } from "../../../common/configs/prismaClient.js";
import { ACTIVE_STATUS, DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { PRODUCT_TYPES, productTypeById } from "../../../common/constants/productTypes.constants.js";
import { SETTINGS } from "../../../common/constants/settings.constants.js";
import { REASON_SCOPES, reasonsOfScope, transitionReasonById } from "../../../common/constants/transitionReasons.constants.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, diffFields, writeAudit } from "../../../common/services/audit.service.js";
import { findExportRows, renderExport } from "../../../common/services/export.service.js";
import { containsFilter, dateRangeFilter, filtersWhere, idFilter, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { countBy, facetOptions, withoutFilters } from "../../../common/utils/facets.utils.js";
import { markupFromPrice, moneyText, percentText } from "../../../common/utils/money.utils.js";
import { parseBarcode } from "../../../common/utils/barcode.utils.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { getSettingValue } from "../../app/settings/settings.service.js";
import { addMonthsText, EXPIRY_NAMES, EXPIRY_STATES, expiryState } from "../../inventory/stock/stock.service.js";
import { lotUnitCosts, MOVEMENT_TYPES, removeStock, returnStock, SERIAL_STATES, stockByLot } from "../../inventory/stock/stockLedger.js";
import { notifyLowStockCrossings, removedByProduct } from "../../inventory/stock/stockAlerts.js";
import { LOT_IDENTITY_SELECT, lotIdentity, PRODUCT_IDENTITY_SELECT } from "../../inventory/stock/lotIdentity.js";
import { publishNotifications } from "../../../common/services/notification.service.js";
import { applySalePrices } from "../../admin/products/products.service.js";
import { PRICE_MESSAGES } from "../../admin/products/productPricing.js";
import { documentNumber } from "../../billing/documents/documentsTerms.js";
import {
  ACTION_NAMES,
  assertReadyToDispatch,
  assertStateAllows,
  assertTransition,
  dateText,
  historyRow,
  linesText,
  linesUpdatePrices,
  lotLabel,
  MESSAGES,
  parseSaleNumber,
  previewAmounts,
  resolveHeader,
  resolveLines,
  saleNumber,
  STATE_ALLOWS,
  STATE_NAMES,
  STATES,
  todayText,
  toDateValue,
} from "./salesTerms.js";

const AUDITED_FIELDS = ["cus_id", "cad_id", "sal_date", "sal_notes", "sal_subtotal", "sal_vat", "sal_total", "sal_state", "sta_id", "lines"];

export const SALE_SORT_FIELDS = Object.freeze({
  number: (dir) => [{ sal_id: dir }],
  saleDate: (dir) => [{ sal_date: dir }, { sal_id: dir }],
  customer: (dir) => [{ tbl_customers: { cus_business_name: dir } }, { sal_id: "desc" }],
  total: (dir) => [{ sal_total: dir }, { sal_id: "desc" }],
  updatedAt: (dir) => [{ sal_update_at: dir }, { sal_id: "desc" }],
});

const CUSTOMER_SELECT = Object.freeze({ select: { cus_id: true, cus_business_name: true, cus_document_number: true, cus_check_digit: true, sta_id: true } });

const ADDRESS_SELECT = Object.freeze({
  cad_id: true,
  cad_name: true,
  cad_address: true,
  cad_phone: true,
  cad_delivery_notes: true,
  cad_is_main: true,
  cad_active: true,
  tbl_municipalities: { select: { mun_name: true, tbl_departments: { select: { dep_name: true } } } },
});

const LIST_SELECT = Object.freeze({
  sal_id: true,
  cus_id: true,
  cad_id: true,
  sal_date: true,
  sal_state: true,
  sal_subtotal: true,
  sal_vat: true,
  sal_total: true,
  sal_notes: true,
  sal_dispatched_at: true,
  sal_update_at: true,
  tbl_customers: CUSTOMER_SELECT,
  tbl_customer_addresses: { select: ADDRESS_SELECT },
  updated_by_user: USER_NAME_SELECT,
  _count: { select: { tbl_sale_lines: true } },
  // La cuenta de cobro vigente (SPEC_COBRO, INV-B1: a lo sumo una).
  tbl_billing_documents: { where: { bdo_active_sal_id: { not: null } }, select: { bdo_id: true, bdo_type: true, bdo_number: true, bdo_state: true }, take: 1 },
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
  sta_id: true,
});
const LOT_FIELDS = Object.freeze({ lot_id: true, prd_id: true, lot_number: true, lot_expiry_date: true });

const DETAIL_SELECT = Object.freeze({
  ...LIST_SELECT,
  tbl_sale_lines: {
    orderBy: { sll_order: "asc" },
    include: {
      tbl_products: { select: { ...PRODUCT_FIELDS, ...PRODUCT_IDENTITY_SELECT } },
      tbl_inventory_lots: { select: { ...LOT_FIELDS, ...LOT_IDENTITY_SELECT } },
      tbl_sale_line_serials: { orderBy: { sls_id: "asc" }, select: { ser_id: true, tbl_inventory_serials: { select: { ser_serial: true } } } },
      // Lo devuelto en notas crédito emitidas (SPEC_COBRO, "Efectos de la venta"; DESGLOSE_COBRO_ETAPA2, N15).
      tbl_billing_document_lines: { where: { tbl_billing_documents: { bdo_type: "CREDIT_NOTE", bdo_state: "ISSUED" } }, select: { bdl_quantity: true } },
    },
  },
  tbl_sale_status_history: {
    orderBy: { ssh_id: "asc" },
    select: { ssh_action: true, ssh_from_state: true, ssh_to_state: true, trr_id: true, ssh_observation: true, ssh_create_at: true, tbl_users: USER_NAME_SELECT },
  },
});

const cityText = (address) => {
  const municipality = address?.tbl_municipalities;
  return municipality ? `${municipality.mun_name} (${municipality.tbl_departments.dep_name})` : null;
};

const addressDto = (a) => ({
  cadId: a.cad_id,
  name: a.cad_name,
  address: a.cad_address,
  cityText: cityText(a),
  phone: a.cad_phone,
  deliveryNotes: a.cad_delivery_notes,
  isMain: a.cad_is_main,
  active: a.cad_active,
});

const chargeAccountDto = (doc) => (doc ? { bdoId: doc.bdo_id, number: doc.bdo_number, numberText: documentNumber(doc.bdo_type, doc.bdo_number), state: doc.bdo_state } : null);

const toDto = (row) => ({
  salId: row.sal_id,
  number: saleNumber(row.sal_id),
  cusId: row.cus_id,
  customerName: row.tbl_customers?.cus_business_name ?? null,
  customerDocument: row.tbl_customers ? formatDocument(row.tbl_customers.cus_document_number, row.tbl_customers.cus_check_digit) : null,
  cadId: row.cad_id,
  address: row.tbl_customer_addresses ? addressDto(row.tbl_customer_addresses) : null,
  // Texto corto de la entrega para el listado y la exportación: dirección y municipio.
  deliveryText: row.tbl_customer_addresses ? [row.tbl_customer_addresses.cad_address, cityText(row.tbl_customer_addresses)].filter(Boolean).join(", ") : null,
  saleDate: dateText(row.sal_date),
  state: row.sal_state,
  stateName: STATE_NAMES[row.sal_state],
  subtotal: moneyText(row.sal_subtotal),
  vat: moneyText(row.sal_vat),
  total: moneyText(row.sal_total),
  notes: row.sal_notes,
  lineCount: row._count?.tbl_sale_lines ?? 0,
  dispatchedAt: row.sal_dispatched_at,
  allowedActions: [...(STATE_ALLOWS[row.sal_state] ?? [])],
  chargeAccount: chargeAccountDto(row.tbl_billing_documents?.[0]),
  updatedAt: row.sal_update_at,
  updatedByName: userFullName(row.updated_by_user),
});

const lineDto = (line) => {
  const product = line.tbl_products;
  const type = productTypeById(product.pty_id);
  const lot = line.tbl_inventory_lots;
  return {
    sllId: line.sll_id,
    prdId: line.prd_id,
    productCode: product.prd_code,
    productName: product.prd_name,
    tracksStock: Boolean(type?.tracksStock),
    tracksLot: product.prd_tracks_lot,
    tracksExpiry: product.prd_tracks_expiry,
    usesSerial: Boolean(type?.usesSerial),
    lotId: line.lot_id,
    lotNumber: lot?.lot_number ?? null,
    expiryDate: dateText(lot?.lot_expiry_date),
    // Marca, laboratorio y registro del lote (DESGLOSE_LOTE_MARCA_REGISTRO).
    ...lotIdentity(lot, product),
    quantity: line.sll_quantity,
    returnedQuantity: (line.tbl_billing_document_lines ?? []).reduce((acc, l) => acc + l.bdl_quantity, 0),
    unitPrice: moneyText(line.sll_unit_price),
    vatRate: moneyText(line.sll_vat_rate),
    subtotal: moneyText(line.sll_subtotal),
    vat: moneyText(line.sll_vat),
    total: moneyText(line.sll_total),
    unitCost: moneyText(line.sll_unit_cost),
    currentSalePrice: moneyText(product.prd_sale_price),
    updateProductPrice: Boolean(line.sll_update_product_price),
    profitPercent: percentText(line.sll_profit_percent),
    serIds: line.tbl_sale_line_serials.map((s) => s.ser_id),
    serials: line.tbl_sale_line_serials.map((s) => s.tbl_inventory_serials.ser_serial),
  };
};

const toDetailDto = (row) => ({
  ...toDto(row),
  lines: row.tbl_sale_lines.map(lineDto),
  history: row.tbl_sale_status_history.map((h) => ({
    action: h.ssh_action,
    actionName: ACTION_NAMES[h.ssh_action] ?? h.ssh_action,
    fromState: h.ssh_from_state,
    toState: h.ssh_to_state,
    toStateName: STATE_NAMES[h.ssh_to_state],
    reasonName: h.trr_id ? (transitionReasonById(h.trr_id)?.name ?? null) : null,
    observation: h.ssh_observation,
    createdAt: h.ssh_create_at,
    createdByName: userFullName(h.tbl_users),
  })),
});

// — Listado, opciones de filtro y reporte (DEC-013, DEC-022, DEC-027, DEC-040) —

/** Filtros del listado; `state` es la pestaña del workflow (no es sta_id). */
export const saleListQuery = ({ sortField, sortOrder, number, cusId, prdId, lotNumber, dateFrom, dateTo, state }) => {
  const salId = number ? parseSaleNumber(number) : null;
  const where = filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
    number ? { sal_id: salId ?? 0 } : null,
    idFilter("cus_id", cusId),
    prdId ? { tbl_sale_lines: { some: { prd_id: prdId } } } : null,
    lotNumber ? { tbl_sale_lines: { some: { tbl_inventory_lots: containsFilter("lot_number", lotNumber) } } } : null,
    dateRangeFilter("sal_date", dateFrom, dateTo),
  ]);
  return {
    where,
    whereWithState: state ? { AND: [where, { sal_state: state }] } : where,
    orderBy: resolveOrderBy(SALE_SORT_FIELDS, sortField, sortOrder ?? -1, "number"),
  };
};

const countByState = async (where) => {
  const groups = await prisma.tbl_sales.groupBy({ by: ["sal_state"], where, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.sal_state, g._count._all]));
};

export const paginationSales = async ({ first, rows, page, limit, ...filters }) => {
  const { where, whereWithState, orderBy } = saleListQuery(filters);
  const [result, stateCounts] = await Promise.all([
    paginate(prisma.tbl_sales, { where: whereWithState, select: LIST_SELECT, orderBy }, { first, rows, page, limit }),
    countByState(where),
  ]);
  return { ...result, results: result.results.map(toDto), stateCounts };
};

/** Clientes y productos que tienen ventas entre las que dejan pasar los demás filtros. */
export const getSaleFilterOptions = async ({ first, rows, page, limit, sortField, sortOrder, ...filters }) => {
  const whereWithout = (key) => saleListQuery(withoutFilters(filters, [key])).whereWithState;
  const [customers, productPairs] = await Promise.all([
    countBy(prisma.tbl_sales, whereWithout("cusId"), "cus_id"),
    prisma.tbl_sale_lines.groupBy({ by: ["prd_id", "sal_id"], where: { tbl_sales: whereWithout("prdId") } }),
  ]);
  const products = new Map();
  for (const pair of productPairs) products.set(pair.prd_id, (products.get(pair.prd_id) ?? 0) + 1);

  const customerIds = [...new Set([...customers.keys(), ...(filters.cusId ? [filters.cusId] : [])])];
  const productIds = [...new Set([...products.keys(), ...(filters.prdId ? [filters.prdId] : [])])];
  const [customerRows, productRows] = await Promise.all([
    prisma.tbl_customers.findMany({ where: { cus_id: { in: customerIds } }, select: { cus_id: true, cus_business_name: true } }),
    prisma.tbl_products.findMany({ where: { prd_id: { in: productIds } }, select: { prd_id: true, prd_code: true, prd_name: true } }),
  ]);
  const customerNames = new Map(customerRows.map((r) => [r.cus_id, r.cus_business_name]));
  const productNames = new Map(productRows.map((r) => [r.prd_id, `${r.prd_code} · ${r.prd_name}`]));
  return {
    cusId: facetOptions(customers, (id) => customerNames.get(id), filters.cusId),
    prdId: facetOptions(products, (id) => productNames.get(id), filters.prdId),
  };
};

const EXPORT_COLUMNS = Object.freeze([
  { header: "Número", key: "number", width: 11 },
  { header: "Estado", key: "stateName", width: 11 },
  { header: "Cliente", key: "customerName", width: 30, wrap: true },
  { header: "Documento", key: "customerDocument", width: 15 },
  { header: "Fecha", key: "saleDate", width: 12 },
  { header: "Entrega", key: "deliveryText", width: 30, wrap: true },
  { header: "Líneas", key: "lineCount", width: 7 },
  { header: "Total", key: "total", width: 14, type: "money" },
  { header: "Observaciones", key: "notes", width: 30, wrap: true },
]);

/** Detalle del reporte: una fila por línea vendida, con los datos de su venta. */
const EXPORT_DETAIL_COLUMNS = Object.freeze([
  { header: "Número", key: "number", width: 11 },
  { header: "Estado", key: "stateName", width: 13 },
  { header: "Cliente", key: "customerName", width: 20, wrap: true },
  { header: "Fecha", key: "saleDate", width: 12 },
  { header: "Código", key: "productCode", width: 9 },
  { header: "Producto", key: "productName", width: 30, wrap: true },
  { header: "Lote", key: "lotNumber", width: 14 },
  { header: "Vencimiento", key: "expiryDate", width: 13 },
  { header: "Cantidad", key: "quantity", width: 10, type: "number" },
  { header: "Precio unitario", key: "unitPrice", width: 15, type: "money" },
  { header: "Total", key: "total", width: 15, type: "money" },
  { header: "Seriales", key: "serials", width: 12, wrap: true },
]);

const EXPORT_LINE_SELECT = Object.freeze({
  sal_id: true,
  sll_order: true,
  sll_quantity: true,
  sll_unit_price: true,
  sll_total: true,
  tbl_products: { select: { prd_code: true, prd_name: true } },
  tbl_inventory_lots: { select: { lot_number: true, lot_expiry_date: true } },
  tbl_sale_line_serials: { orderBy: { sls_id: "asc" }, select: { tbl_inventory_serials: { select: { ser_serial: true } } } },
});

const exportDetailRows = async (sales) => {
  const byId = new Map(sales.map((s, index) => [s.salId, { sale: s, index }]));
  const lines = await findExportRows(
    prisma.tbl_sale_lines,
    { where: { sal_id: { in: [...byId.keys()] } }, select: EXPORT_LINE_SELECT, orderBy: [{ sal_id: "asc" }, { sll_order: "asc" }] },
    { allowEmpty: true }
  );
  return lines
    .map((line) => ({ line, ...byId.get(line.sal_id) }))
    .sort((a, b) => a.index - b.index || a.line.sll_order - b.line.sll_order)
    .map(({ line, sale }) => ({
      number: sale.number,
      stateName: sale.stateName,
      customerName: sale.customerName,
      saleDate: sale.saleDate,
      productCode: line.tbl_products.prd_code,
      productName: line.tbl_products.prd_name,
      lotNumber: line.tbl_inventory_lots?.lot_number ?? null,
      expiryDate: dateText(line.tbl_inventory_lots?.lot_expiry_date),
      quantity: line.sll_quantity,
      unitPrice: moneyText(line.sll_unit_price),
      total: moneyText(line.sll_total),
      serials: line.tbl_sale_line_serials.map((s) => s.tbl_inventory_serials.ser_serial).join(", ") || null,
    }));
};

const describeFilters = async ({ number, cusId, prdId, lotNumber, dateFrom, dateTo, state }) => {
  const customer = cusId ? await prisma.tbl_customers.findUnique({ where: { cus_id: cusId }, select: { cus_business_name: true } }) : null;
  const product = prdId ? await prisma.tbl_products.findUnique({ where: { prd_id: prdId }, select: { prd_code: true, prd_name: true } }) : null;
  const entries = [
    ["Número", number],
    ["Cliente", customer?.cus_business_name],
    ["Producto", product ? `${product.prd_code} · ${product.prd_name}` : null],
    ["Lote", lotNumber],
    ["Desde", dateFrom],
    ["Hasta", dateTo],
    ["Estado", state ? STATE_NAMES[state] : null],
  ];
  return entries.filter(([, value]) => value).map(([label, value]) => ({ label, value: String(value) }));
};

export const exportSales = async ({ format, first, rows, page, limit, ...filters }) => {
  const { whereWithState, orderBy } = saleListQuery(filters);
  const found = await findExportRows(prisma.tbl_sales, { where: whereWithState, select: LIST_SELECT, orderBy });
  const sales = found.map(toDto);
  const details = { title: "Detalle de ventas", columns: EXPORT_DETAIL_COLUMNS, rows: await exportDetailRows(sales) };
  return renderExport({ format, title: "Ventas", columns: EXPORT_COLUMNS, rows: sales, filters: await describeFilters(filters), details });
};

export const getSale = async (salId) => {
  const row = await prisma.tbl_sales.findFirst({ where: { sal_id: salId, sta_id: { not: DELETED_STATUS } }, select: DETAIL_SELECT });
  if (!row) throw notFound(MESSAGES.notFound);
  return toDetailDto(row);
};

/** Direcciones de entrega activas de un cliente, la principal primero (para elegir la de la venta). */
export const getCustomerAddresses = async ({ cusId }) => {
  const rows = await prisma.tbl_customer_addresses.findMany({
    where: { cus_id: cusId, cad_active: true, tbl_customers: { sta_id: { not: DELETED_STATUS } } },
    select: ADDRESS_SELECT,
    orderBy: [{ cad_is_main: "desc" }, { cad_order: "asc" }],
  });
  return rows.map(addressDto);
};

const FEFO_LAST = "9999-12-31";

/**
 * Producto y sus lotes con existencia, en orden FEFO (vence primero → sin vencimiento al final), con el
 * estado de vencimiento a la fecha de la venta. El primero vendible es el que se propone (SPEC_VENTAS,
 * decisión 3); un lote vencido se muestra pero no se puede vender (decisión 6).
 */
export const getAvailableLots = async ({ prdId, date, withCost = false }) => {
  const product = await prisma.tbl_products.findFirst({
    where: { prd_id: prdId, sta_id: { not: DELETED_STATUS } },
    select: { ...PRODUCT_FIELDS, ...PRODUCT_IDENTITY_SELECT },
  });
  if (!product) throw notFound("No se encontró el producto.");
  const type = productTypeById(product.pty_id);
  const productDto = {
    prdId: product.prd_id,
    code: product.prd_code,
    name: product.prd_name,
    salePrice: moneyText(product.prd_sale_price),
    profitPercent: percentText(product.prd_profit_percent),
    tracksStock: Boolean(type?.tracksStock),
    tracksLot: product.prd_tracks_lot,
    tracksExpiry: product.prd_tracks_expiry,
    usesSerial: Boolean(type?.usesSerial),
    active: product.sta_id === ACTIVE_STATUS,
  };
  if (!type?.tracksStock) return { product: productDto, lots: [] };

  const lots = await prisma.tbl_inventory_lots.findMany({ where: { prd_id: prdId }, select: { ...LOT_FIELDS, ...LOT_IDENTITY_SELECT } });
  const [stock, months] = await Promise.all([stockByLot(prisma, lots.map((l) => l.lot_id)), getSettingValue(SETTINGS.EXPIRY_WARNING_MONTHS.key)]);
  const day = date || todayText();
  const warningLimit = addMonthsText(day, Number.parseInt(months, 10));
  const withStock = lots.filter((lot) => (stock.get(lot.lot_id) ?? 0) > 0);
  // Costo promedio del lote sin IVA (el del kardex), solo con admin.products.editPrice.
  const costs = withCost ? await lotUnitCosts(prisma, withStock.map((l) => l.lot_id)) : null;
  const available = withStock
    .map((lot) => ({ lot, stock: stock.get(lot.lot_id), expiry: dateText(lot.lot_expiry_date) }))
    .sort((a, b) => (a.expiry ?? FEFO_LAST).localeCompare(b.expiry ?? FEFO_LAST) || a.lot.lot_id - b.lot.lot_id)
    .map((l) => {
      const state = expiryState(l.expiry, day, warningLimit);
      return {
        lotId: l.lot.lot_id,
        lotNumber: l.lot.lot_number,
        expiryDate: l.expiry,
        ...lotIdentity(l.lot, product),
        stock: l.stock,
        expiryState: state,
        expiryName: EXPIRY_NAMES[state],
        sellable: state !== EXPIRY_STATES.EXPIRED,
        ...(costs ? { unitCost: moneyText(costs.get(l.lot.lot_id)) } : {}),
      };
    });
  return { product: productDto, lots: available };
};

const SEARCH_LIMIT = 30;
const SERVICE_TYPE_IDS = Object.values(PRODUCT_TYPES)
  .filter((t) => !t.tracksStock)
  .map((t) => t.id);

/**
 * Lo que se puede vender a la fecha, una opción por lote (DESGLOSE_LOTE_MARCA_REGISTRO): cada lote con
 * existencia y no vencido (el mismo día del vencimiento todavía se vende, como en el despacho), con su
 * marca, laboratorio y registro sanitario; los servicios, una opción sin lote. Busca por código, nombre o
 * código de barras; sin texto, todo lo disponible. Por nombre del producto y, dentro de él, FEFO. El tope
 * es por producto. El despacho vuelve a verificar la existencia bajo bloqueo (INV-I1, INV-V5).
 */
export const searchSaleProducts = async ({ search, date }) => {
  const text = typeof search === "string" ? search.trim() : "";
  const barcode = text ? parseBarcode(text).code : "";
  const matches = text
    ? { OR: [{ prd_code: { contains: text } }, { prd_name: { contains: text } }, ...(barcode ? [{ tbl_product_barcodes: { some: { pbc_code: barcode } } }] : [])] }
    : {};
  const day = toDateValue(date || todayText());
  const [lots, services] = await Promise.all([
    prisma.tbl_inventory_lots.findMany({
      where: {
        OR: [{ lot_expiry_date: null }, { lot_expiry_date: { gte: day } }],
        tbl_products: { sta_id: ACTIVE_STATUS, pty_id: { notIn: SERVICE_TYPE_IDS }, ...matches },
      },
      select: { ...LOT_FIELDS, ...LOT_IDENTITY_SELECT },
    }),
    prisma.tbl_products.findMany({
      where: { sta_id: ACTIVE_STATUS, pty_id: { in: SERVICE_TYPE_IDS }, ...matches },
      select: { prd_id: true },
    }),
  ]);
  const stock = await stockByLot(prisma, lots.map((l) => l.lot_id));
  const lotsByProduct = new Map();
  for (const lot of lots) {
    const quantity = stock.get(lot.lot_id) ?? 0;
    if (quantity <= 0) continue;
    if (!lotsByProduct.has(lot.prd_id)) lotsByProduct.set(lot.prd_id, []);
    lotsByProduct.get(lot.prd_id).push({ lot, quantity, expiry: dateText(lot.lot_expiry_date) });
  }
  const ids = [...lotsByProduct.keys(), ...services.map((p) => p.prd_id)];
  if (!ids.length) return [];
  const products = await prisma.tbl_products.findMany({
    where: { prd_id: { in: ids } },
    select: { ...PRODUCT_FIELDS, ...PRODUCT_IDENTITY_SELECT },
    orderBy: { prd_name: "asc" },
    take: SEARCH_LIMIT,
  });
  return products.flatMap((p) => {
    const type = productTypeById(p.pty_id);
    const base = {
      prdId: p.prd_id,
      label: `${p.prd_code} · ${p.prd_name}`,
      code: p.prd_code,
      name: p.prd_name,
      salePrice: moneyText(p.prd_sale_price),
      tracksStock: Boolean(type?.tracksStock),
      usesSerial: Boolean(type?.usesSerial),
    };
    if (!type?.tracksStock) {
      return [{ ...base, value: String(p.prd_id), lotId: null, available: null, lotNumber: null, expiryDate: null, ...lotIdentity(null, p) }];
    }
    return lotsByProduct
      .get(p.prd_id)
      .sort((a, b) => (a.expiry ?? FEFO_LAST).localeCompare(b.expiry ?? FEFO_LAST) || a.lot.lot_id - b.lot.lot_id)
      .map(({ lot, quantity, expiry }) => ({
        ...base,
        value: `${p.prd_id}-${lot.lot_id}`,
        lotId: lot.lot_id,
        available: quantity,
        lotNumber: lot.lot_number,
        expiryDate: expiry,
        ...lotIdentity(lot, p),
      }));
  });
};

/** Seriales en existencia de un lote (para elegir los que salen en un equipo). */
export const getLotSerials = async ({ lotId }) => {
  const rows = await prisma.tbl_inventory_serials.findMany({
    where: { lot_id: lotId, ser_state: SERIAL_STATES.IN_STOCK },
    select: { ser_id: true, ser_serial: true },
    orderBy: { ser_serial: "asc" },
  });
  return rows.map((r) => ({ serId: r.ser_id, serial: r.ser_serial }));
};

/** Vista previa de importes mientras se digita la venta (mismo redondeo que al guardar). */
export const calculateSale = ({ lines }) => previewAmounts(lines);

/** Motivos de anulación (selector, solo sesión). */
export const getCancelReasons = () =>
  reasonsOfScope(REASON_SCOPES.SALE_CANCEL).map((r) => ({ trrId: r.id, key: r.key, name: r.name, requiresObservation: r.requiresObservation }));

// — Guardar el borrador —

/**
 * El cliente existe y está activo (uno inactivo solo si el borrador ya lo tenía). La dirección es de
 * ese cliente y está activa (o es la que el borrador ya tenía). Los productos: no eliminados, y activos
 * salvo los que el borrador ya tenía. Los lotes elegidos se leen para verificar que sean del producto.
 */
const assertReferences = async (tx, header, productIds, lotIds, before) => {
  const customer = await tx.tbl_customers.findUnique({ where: { cus_id: header.cus_id }, select: { sta_id: true } });
  const keptCustomer = before?.cus_id === header.cus_id;
  if (!customer || customer.sta_id === DELETED_STATUS || (customer.sta_id !== ACTIVE_STATUS && !keptCustomer)) {
    throw httpError(400, MESSAGES.customerUnavailable);
  }
  const address = await tx.tbl_customer_addresses.findUnique({ where: { cad_id: header.cad_id }, select: { cus_id: true, cad_active: true } });
  const keptAddress = before?.cad_id === header.cad_id;
  if (!address || address.cus_id !== header.cus_id || (!address.cad_active && !keptAddress)) throw httpError(400, MESSAGES.addressUnavailable);

  const products = await tx.tbl_products.findMany({ where: { prd_id: { in: productIds } }, select: PRODUCT_FIELDS });
  const byId = new Map(products.map((p) => [p.prd_id, p]));
  const kept = new Set((before?.tbl_sale_lines ?? []).map((l) => l.prd_id));
  for (const id of productIds) {
    const product = byId.get(id);
    if (!product || product.sta_id === DELETED_STATUS || (product.sta_id !== ACTIVE_STATUS && !kept.has(id))) {
      const label = product?.prd_code ?? `#${id}`;
      throw httpError(400, `El producto ${label} no está disponible. Quítalo de la venta.`);
    }
  }
  const lots = lotIds.length ? await tx.tbl_inventory_lots.findMany({ where: { lot_id: { in: lotIds } }, select: LOT_FIELDS }) : [];
  return { productsById: byId, lotsById: new Map(lots.map((l) => [l.lot_id, l])) };
};

/** Crea las líneas (una a una: los seriales necesitan el id de su línea). */
const createLines = async (tx, salId, lines) => {
  for (const line of lines) {
    await tx.tbl_sale_lines.create({
      data: {
        ...line.data,
        sal_id: salId,
        ...(line.serIds.length ? { tbl_sale_line_serials: { create: line.serIds.map((ser_id) => ({ ser_id })) } } : {}),
      },
    });
  }
};

const auditView = (header, totals, lineRows, productsById, lotsById) => ({
  ...header,
  sal_date: dateText(header.sal_date),
  sal_subtotal: moneyText(totals.sal_subtotal),
  sal_vat: moneyText(totals.sal_vat),
  sal_total: moneyText(totals.sal_total),
  lines: linesText(lineRows, productsById, lotsById),
});

const idempotencyTarget = {
  model: "tbl_sales",
  keyField: "sal_idempotency_key",
  hashField: "sal_idempotency_hash",
  ownerField: "sal_create_by",
  replay: (row) => ({ message: MESSAGES.created, salId: row.sal_id, number: saleNumber(row.sal_id) }),
};

const uniqueIds = (values) => [...new Set(values.filter(Boolean))];

/** Crea (salId 0 o ausente) o edita un borrador. Las líneas se reemplazan enteras. No reserva existencia. */
export const saveSale = async ({ salId, input, canEditPrice = false, ctx, idempotencyKey }) => {
  // La casilla "Actualizar el precio del producto" exige admin.products.editPrice (SPEC_PRECIO_GANANCIA).
  if (!canEditPrice && linesUpdatePrices(input.lines)) throw httpError(403, PRICE_MESSAGES.forbidden);
  const header = resolveHeader(input);
  const productIds = uniqueIds((input.lines ?? []).map((l) => l.prdId));
  const lotIds = uniqueIds((input.lines ?? []).map((l) => l.lotId));
  const locks = { CLIENTE: header.cus_id, ...(productIds.length ? { PRODUCTO: productIds } : {}) };

  if (!salId) {
    return runIdempotent({
      target: idempotencyTarget,
      key: idempotencyKey,
      ownerId: ctx.useId,
      payload: input,
      execute: (idempotencyData) =>
        withLockedTransaction(locks, async (tx) => {
          const { productsById, lotsById } = await assertReferences(tx, header, productIds, lotIds, null);
          const { lines, totals } = resolveLines(input.lines, productsById, lotsById);
          const created = await tx.tbl_sales.create({
            data: { ...header, ...totals, ...idempotencyData, sal_state: STATES.DRAFT, sta_id: ACTIVE_STATUS, sal_create_by: ctx.useId, sal_update_by: ctx.useId },
            select: { sal_id: true },
          });
          await createLines(tx, created.sal_id, lines);
          await writeAudit(tx, {
            entity: AUDIT_ENTITIES.SALE,
            recordId: created.sal_id,
            operation: AUDIT_OPERATIONS.CREATE,
            ctx,
            changes: diffFields({}, { ...auditView(header, totals, lines.map((l) => l.data), productsById, lotsById), sal_state: STATES.DRAFT }, AUDITED_FIELDS),
          });
          return { message: MESSAGES.created, salId: created.sal_id, number: saleNumber(created.sal_id) };
        }),
    });
  }

  return withLockedTransaction(
    { VENTA: salId, ...locks },
    async (tx) => {
      const before = await tx.tbl_sales.findUnique({
        where: { sal_id: salId },
        include: { tbl_sale_lines: { orderBy: { sll_order: "asc" } } },
      });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
      assertStateAllows(before.sal_state, "edit");
      const oldLotIds = uniqueIds(before.tbl_sale_lines.map((l) => l.lot_id));
      const { productsById, lotsById } = await assertReferences(tx, header, productIds, uniqueIds([...lotIds, ...oldLotIds]), before);
      const { lines, totals } = resolveLines(input.lines, productsById, lotsById);

      const oldLineIds = before.tbl_sale_lines.map((l) => l.sll_id);
      if (oldLineIds.length) {
        await tx.tbl_sale_line_serials.deleteMany({ where: { sll_id: { in: oldLineIds } } });
        await tx.tbl_sale_lines.deleteMany({ where: { sal_id: salId } });
      }
      await tx.tbl_sales.update({ where: { sal_id: salId }, data: { ...header, ...totals, sal_update_by: ctx.useId } });
      await createLines(tx, salId, lines);

      const oldProducts = await tx.tbl_products.findMany({ where: { prd_id: { in: before.tbl_sale_lines.map((l) => l.prd_id) } }, select: PRODUCT_FIELDS });
      const allProducts = new Map([...oldProducts.map((p) => [p.prd_id, p]), ...productsById]);
      const changes = diffFields(
        auditView(before, before, before.tbl_sale_lines, allProducts, lotsById),
        auditView(header, totals, lines.map((l) => l.data), allProducts, lotsById),
        AUDITED_FIELDS
      );
      if (changes.length) await writeAudit(tx, { entity: AUDIT_ENTITIES.SALE, recordId: salId, operation: AUDIT_OPERATIONS.UPDATE, ctx, changes });
      return { message: MESSAGES.updated, salId, number: saleNumber(salId) };
    },
    { idempotent: true }
  );
};

/** Eliminar un borrador (lógico). Una venta despachada se anula, no se elimina. */
export const deleteSale = ({ salId, ctx }) =>
  withLockedTransaction({ VENTA: salId }, async (tx) => {
    const before = await tx.tbl_sales.findUnique({ where: { sal_id: salId } });
    if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
    assertStateAllows(before.sal_state, "delete");
    await tx.tbl_sales.update({
      where: { sal_id: salId },
      data: { sta_id: DELETED_STATUS, sal_delete_by: ctx.useId, sal_delete_at: new Date(), sal_update_by: ctx.useId },
    });
    await writeAudit(tx, { entity: AUDIT_ENTITIES.SALE, recordId: salId, operation: AUDIT_OPERATIONS.DELETE, ctx, changes: diffFields(before, { sta_id: DELETED_STATUS }, AUDITED_FIELDS) });
    return { message: MESSAGES.deleted };
  });

// — Transiciones —

const TRANSITION_MESSAGES = Object.freeze({
  dispatch: "Venta despachada: la mercancía salió del inventario.",
  cancel: "Venta anulada: sus unidades volvieron al inventario.",
});

const historyTarget = {
  model: "tbl_sale_status_history",
  keyField: "ssh_idempotency_key",
  hashField: "ssh_idempotency_hash",
  ownerField: "ssh_create_by",
  replay: (row) => ({ message: TRANSITION_MESSAGES[row.ssh_action], salId: row.sal_id, state: row.ssh_to_state }),
};

const sortedIds = (values) => uniqueIds(values).sort((a, b) => a - b);

/** Cliente, productos y lotes del documento, leídos antes del bloqueo para saber qué bloquear. */
const lockTargets = async (salId) => {
  const row = await prisma.tbl_sales.findFirst({
    where: { sal_id: salId, sta_id: { not: DELETED_STATUS } },
    select: { cus_id: true, tbl_sale_lines: { select: { prd_id: true, lot_id: true } } },
  });
  if (!row) throw notFound(MESSAGES.notFound);
  return {
    cusId: row.cus_id,
    productIds: sortedIds(row.tbl_sale_lines.map((l) => l.prd_id)),
    lotIds: sortedIds(row.tbl_sale_lines.map((l) => l.lot_id)),
  };
};

const sameIds = (a, b) => a.length === b.length && sortedIds(a).every((id, i) => id === sortedIds(b)[i]);

const lockMap = (salId, targets) => ({
  VENTA: salId,
  CLIENTE: targets.cusId,
  ...(targets.productIds.length ? { PRODUCTO: targets.productIds } : {}),
  ...(targets.lotIds.length ? { LOTE: targets.lotIds } : {}),
});

/** Lee la venta bajo bloqueo y verifica que cliente, productos y lotes sean los que se bloquearon. */
const loadLocked = async (tx, salId, targets) => {
  const row = await tx.tbl_sales.findUnique({
    where: { sal_id: salId },
    include: { tbl_sale_lines: { orderBy: { sll_order: "asc" }, include: { tbl_sale_line_serials: { orderBy: { sls_id: "asc" } } } } },
  });
  if (!row || row.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
  const productIds = row.tbl_sale_lines.map((l) => l.prd_id);
  const lotIds = row.tbl_sale_lines.map((l) => l.lot_id);
  if (row.cus_id !== targets.cusId || !sameIds(uniqueIds(productIds), targets.productIds) || !sameIds(uniqueIds(lotIds), targets.lotIds)) {
    throw httpError(409, MESSAGES.changedWhileLocking);
  }
  return row;
};

const productsOf = async (tx, ids) => new Map((await tx.tbl_products.findMany({ where: { prd_id: { in: ids } }, select: PRODUCT_FIELDS })).map((p) => [p.prd_id, p]));
const lotsOf = async (tx, ids) =>
  new Map((ids.length ? await tx.tbl_inventory_lots.findMany({ where: { lot_id: { in: ids } }, select: LOT_FIELDS }) : []).map((l) => [l.lot_id, l]));

const serialTexts = async (tx, serIds) => {
  if (!serIds.length) return new Map();
  const rows = await tx.tbl_inventory_serials.findMany({ where: { ser_id: { in: serIds } }, select: { ser_id: true, ser_serial: true } });
  return new Map(rows.map((r) => [r.ser_id, r.ser_serial]));
};

/** Líneas con sus seriales como texto, para la bitácora. */
const withSerials = (lines, serials) => lines.map((l) => ({ ...l, serials: (l.tbl_sale_line_serials ?? []).map((s) => serials.get(s.ser_id) ?? `#${s.ser_id}`) }));

const unitsOf = (lines) => lines.reduce((acc, line) => acc + line.sll_quantity, 0);

/**
 * Despachar: la mercancía sale del inventario. Bajo el bloqueo de VENTA → CLIENTE → PRODUCTO → LOTE:
 * guardas (lote del producto, no vencido), costo de cada lote, salidas con verificación de existencia
 * (INV-I1) y seriales vendidos; después el estado, el historial y la bitácora. Si un producto cruza su
 * existencia mínima, el aviso se crea en la misma transacción y se publica después del commit (SPEC_NOTIFICACIONES, etapa E).
 */
export const dispatchSale = async ({ salId, ctx, idempotencyKey }) => {
  const targets = await lockTargets(salId);
  let notifications = [];
  const result = await runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { salId, action: "dispatch" },
    execute: (idempotencyData) =>
      withLockedTransaction(lockMap(salId, targets), async (tx) => {
        const sale = await loadLocked(tx, salId, targets);
        const rule = assertTransition("dispatch", sale.sal_state);
        const customer = await tx.tbl_customers.findUnique({ where: { cus_id: sale.cus_id }, select: { sta_id: true } });
        if (!customer || customer.sta_id === DELETED_STATUS) throw httpError(400, MESSAGES.customerUnavailable);
        const productsById = await productsOf(tx, targets.productIds);
        for (const product of productsById.values()) {
          if (product.sta_id === DELETED_STATUS) throw httpError(400, `El producto ${product.prd_code} fue eliminado. Quítalo de la venta.`);
        }
        const lotsById = await lotsOf(tx, targets.lotIds);
        assertReadyToDispatch(sale.tbl_sale_lines, productsById, lotsById, sale.sal_date);

        const stocked = sale.tbl_sale_lines.filter((l) => l.lot_id);
        const costs = await lotUnitCosts(tx, stocked.map((l) => l.lot_id));
        for (const line of stocked) {
          await tx.tbl_sale_lines.update({ where: { sll_id: line.sll_id }, data: { sll_unit_cost: costs.get(line.lot_id) } });
        }
        // Las líneas marcadas pasan su precio al producto (INV-P1). El porcentaje es el de la línea; si no
        // lo trae, sale del costo real del lote al despachar (nulo sin costo).
        const pricesUpdated = await applySalePrices(
          tx,
          sale.tbl_sale_lines
            .filter((line) => line.sll_update_product_price)
            .map((line) => ({
              prdId: line.prd_id,
              price: line.sll_unit_price,
              percent: line.sll_profit_percent ?? (line.lot_id ? markupFromPrice(costs.get(line.lot_id), line.sll_unit_price) : null),
            })),
          ctx
        );
        await removeStock(tx, {
          salId,
          lines: stocked.map((line) => ({
            sllId: line.sll_id,
            lotId: line.lot_id,
            quantity: line.sll_quantity,
            unitCost: costs.get(line.lot_id),
            serIds: line.tbl_sale_line_serials.map((s) => s.ser_id),
            label: lotLabel(lotsById.get(line.lot_id), productsById.get(line.prd_id)),
          })),
          ctx,
        });
        notifications = await notifyLowStockCrossings(tx, removedByProduct(stocked.map((line) => ({ prdId: line.prd_id, quantity: line.sll_quantity }))));

        await tx.tbl_sales.update({ where: { sal_id: salId }, data: { sal_state: rule.to, sal_dispatched_at: new Date(), sal_update_by: ctx.useId } });
        await tx.tbl_sale_status_history.create({ data: { ...historyRow({ salId, action: "dispatch", from: sale.sal_state, ctx }), ...idempotencyData } });
        const serials = await serialTexts(tx, sale.tbl_sale_lines.flatMap((l) => l.tbl_sale_line_serials.map((s) => s.ser_id)));
        const costed = sale.tbl_sale_lines.map((l) => ({ ...l, sll_unit_cost: l.lot_id ? costs.get(l.lot_id) : null }));
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.SALE,
          recordId: salId,
          operation: AUDIT_OPERATIONS.DISPATCH,
          ctx,
          changes: [
            { field: "sal_state", oldValue: sale.sal_state, newValue: rule.to },
            { field: "lines", oldValue: null, newValue: linesText(withSerials(costed, serials), productsById, lotsById) },
            { field: "sal_total", oldValue: null, newValue: moneyText(sale.sal_total) },
          ],
        });
        return { message: TRANSITION_MESSAGES.dispatch, salId, state: rule.to, units: unitsOf(sale.tbl_sale_lines), pricesUpdated };
      }),
  });
  publishNotifications(notifications);
  return result;
};

/**
 * Anular: sus unidades vuelven al mismo lote con el mismo costo y sus seriales a existencia. Exige un
 * motivo del catálogo (y la observación si es "Otro"). Con una cuenta de cobro vigente, 409: primero se
 * anula la cuenta (SPEC_COBRO, "Efectos de la venta"). La emisión también bloquea la VENTA, así que no se cruzan.
 */
export const cancelSale = async ({ salId, trrId, observation, ctx, idempotencyKey }) => {
  const reason = transitionReasonById(trrId);
  if (!reason || reason.scope !== REASON_SCOPES.SALE_CANCEL) throw httpError(400, MESSAGES.reasonRequired);
  if (reason.requiresObservation && !observation) throw httpError(400, MESSAGES.observationRequired);

  const targets = await lockTargets(salId);
  return runIdempotent({
    target: historyTarget,
    key: idempotencyKey,
    ownerId: ctx.useId,
    payload: { salId, action: "cancel", trrId, observation: observation || null },
    execute: (idempotencyData) =>
      withLockedTransaction(lockMap(salId, targets), async (tx) => {
        const sale = await loadLocked(tx, salId, targets);
        const rule = assertTransition("cancel", sale.sal_state);
        const chargeAccount = await tx.tbl_billing_documents.findFirst({ where: { bdo_active_sal_id: salId }, select: { bdo_type: true, bdo_number: true } });
        if (chargeAccount) throw httpError(409, `Primero anula la cuenta de cobro ${documentNumber(chargeAccount.bdo_type, chargeAccount.bdo_number)}.`);
        const exits = await tx.tbl_inventory_movements.findMany({
          where: { sal_id: salId, mov_type: MOVEMENT_TYPES.SALE },
          select: { lot_id: true, mov_quantity: true, mov_unit_cost: true, sll_id: true },
        });
        const serIds = sale.tbl_sale_lines.flatMap((l) => l.tbl_sale_line_serials.map((s) => s.ser_id));
        await returnStock(tx, { salId, exits, serIds, ctx });

        await tx.tbl_sales.update({ where: { sal_id: salId }, data: { sal_state: rule.to, sal_update_by: ctx.useId } });
        await tx.tbl_sale_status_history.create({
          data: { ...historyRow({ salId, action: "cancel", from: sale.sal_state, ctx, trrId: reason.id, observation }), ...idempotencyData },
        });
        const [productsById, lotsById, serials] = await Promise.all([productsOf(tx, targets.productIds), lotsOf(tx, targets.lotIds), serialTexts(tx, serIds)]);
        await writeAudit(tx, {
          entity: AUDIT_ENTITIES.SALE,
          recordId: salId,
          operation: AUDIT_OPERATIONS.CANCEL,
          ctx,
          changes: [
            { field: "sal_state", oldValue: sale.sal_state, newValue: rule.to },
            { field: "reason", oldValue: null, newValue: observation ? `${reason.name}: ${observation}` : reason.name },
            { field: "lines", oldValue: linesText(withSerials(sale.tbl_sale_lines, serials), productsById, lotsById), newValue: null },
          ],
        });
        return { message: TRANSITION_MESSAGES.cancel, salId, state: rule.to };
      }),
  });
};
