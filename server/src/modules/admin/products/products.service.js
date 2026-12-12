// Productos: CRUD complejo (COMPLEX_CRUD, docs/specs/SPEC_CATALOGO_PRODUCTOS.md). Las reglas que
// dependen del tipo viven en productsTerms.js; aquí, la persistencia: bloqueo del producto y de los
// catálogos que referencia (DEC-019), hijos sincronizados con el padre, idempotencia (DEC-016) y
// bitácora en la misma transacción (DEC-007; el precio es un dato que se audita).
import { prisma } from "../../../common/configs/prismaClient.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { hasEffectivePermission } from "../../../common/services/effectivePermissions.service.js";
import { ACTIVE_STATUS, DELETED_STATUS, STATUS_NAMES } from "../../../common/constants/status.constants.js";
import { PRODUCT_TYPES, productTypeById } from "../../../common/constants/productTypes.constants.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, diffFields, writeAudit } from "../../../common/services/audit.service.js";
import { containsFilter, countByStatus, filtersWhere, idFilter, MAX_ROWS, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { moneyText, percentText, toMoney, toPercent } from "../../../common/utils/money.utils.js";
import { findExportRows, renderExport } from "../../../common/services/export.service.js";
import { countBy, facetOptions, withoutFilters } from "../../../common/utils/facets.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import {
  ingredientsText,
  invalidBarcodeMessage,
  MAX_BARCODES as MAX_BARCODES_PER_PRODUCT,
  MESSAGES,
  resolveBarcode,
  resolveProduct,
  USAGE_NAMES,
} from "./productsTerms.js";
import { isValidGtin, parseBarcode } from "../../../common/utils/barcode.utils.js";

const NOT_FOUND = "No se encontró el producto.";
const DUPLICATE_CODE = "Ya existe un producto con ese código.";
const HAS_MOVEMENTS = "No se puede eliminar el producto: tiene compras o existencias registradas. Desactívalo.";

/** "El código de barras X ya es del producto Y." */
const barcodeTakenMessage = (code, productCode) => `El código de barras ${code} ya es del producto ${productCode}.`;

/** Columnas auditadas, más dos campos derivados de los hijos ("ingredients" y "routes"). */
const AUDITED_FIELDS = [
  "prd_code",
  "prd_name",
  "prd_description",
  "pty_id",
  "cat_id",
  "bra_id",
  "lab_id",
  "prd_reference",
  "prd_sanitary_registration",
  "prd_usage",
  "prd_sale_unit_prs_id",
  "prd_content_quantity",
  "prd_content_prs_id",
  "prd_sale_price",
  "prd_profit_percent",
  "prd_has_vat",
  "prd_vat_rate",
  "prd_tracks_lot",
  "prd_tracks_expiry",
  "prd_is_sterile",
  "prd_cold_chain",
  "prd_min_stock",
  "phf_id",
  "sta_id",
  "ingredients",
  "routes",
  "barcodes",
];

export const PRODUCT_SORT_FIELDS = Object.freeze({
  code: (dir) => [{ prd_code: dir }, { prd_id: "asc" }],
  name: (dir) => [{ prd_name: dir }, { prd_id: "asc" }],
  salePrice: (dir) => [{ prd_sale_price: dir }, { prd_id: "asc" }],
  updatedAt: (dir) => [{ prd_update_at: dir }, { prd_id: "asc" }],
  status: (dir) => [{ sta_id: dir }, { prd_name: "asc" }],
});

const NAME = (prefix) => ({ select: { [`${prefix}_name`]: true } });

const LIST_SELECT = Object.freeze({
  prd_id: true,
  prd_code: true,
  prd_name: true,
  prd_description: true,
  pty_id: true,
  cat_id: true,
  bra_id: true,
  lab_id: true,
  prd_reference: true,
  prd_sanitary_registration: true,
  prd_usage: true,
  prd_sale_unit_prs_id: true,
  prd_content_quantity: true,
  prd_content_prs_id: true,
  prd_sale_price: true,
  prd_profit_percent: true,
  prd_has_vat: true,
  prd_vat_rate: true,
  prd_tracks_lot: true,
  prd_tracks_expiry: true,
  prd_is_sterile: true,
  prd_cold_chain: true,
  prd_min_stock: true,
  phf_id: true,
  sta_id: true,
  prd_update_at: true,
  prd_update_by: true,
  tbl_categories: NAME("cat"),
  tbl_brands: NAME("bra"),
  tbl_laboratories: NAME("lab"),
  sale_unit_presentation: NAME("prs"),
  content_presentation: NAME("prs"),
  tbl_pharmaceutical_forms: NAME("phf"),
  updated_by_user: USER_NAME_SELECT,
});

const DETAIL_SELECT = Object.freeze({
  ...LIST_SELECT,
  tbl_product_ingredients: { select: { pin_name: true, pin_concentration: true, pin_order: true }, orderBy: { pin_order: "asc" } },
  tbl_product_routes: { select: { adr_id: true, tbl_administration_routes: NAME("adr") }, orderBy: { adr_id: "asc" } },
  tbl_product_barcodes: { select: { pbc_code: true }, orderBy: { pbc_id: "asc" } },
});

const toDto = (row) => {
  const type = productTypeById(row.pty_id);
  return {
    prdId: row.prd_id,
    code: row.prd_code,
    name: row.prd_name,
    description: row.prd_description,
    ptyId: row.pty_id,
    typeName: type?.name ?? null,
    catId: row.cat_id,
    categoryName: row.tbl_categories?.cat_name ?? null,
    braId: row.bra_id,
    brandName: row.tbl_brands?.bra_name ?? null,
    labId: row.lab_id,
    laboratoryName: row.tbl_laboratories?.lab_name ?? null,
    reference: row.prd_reference,
    sanitaryRegistration: row.prd_sanitary_registration,
    usage: row.prd_usage,
    usageName: USAGE_NAMES[row.prd_usage] ?? null,
    saleUnitPrsId: row.prd_sale_unit_prs_id,
    saleUnitName: row.sale_unit_presentation?.prs_name ?? null,
    contentQuantity: row.prd_content_quantity,
    contentPrsId: row.prd_content_prs_id,
    contentName: row.content_presentation?.prs_name ?? null,
    salePrice: moneyText(row.prd_sale_price),
    profitPercent: percentText(row.prd_profit_percent),
    hasVat: row.prd_has_vat,
    vatRate: percentText(row.prd_vat_rate),
    tracksLot: row.prd_tracks_lot,
    tracksExpiry: row.prd_tracks_expiry,
    isSterile: row.prd_is_sterile,
    coldChain: row.prd_cold_chain,
    minStock: row.prd_min_stock,
    phfId: row.phf_id,
    pharmaceuticalFormName: row.tbl_pharmaceutical_forms?.phf_name ?? null,
    staId: row.sta_id,
    statusName: STATUS_NAMES[row.sta_id],
    updatedAt: row.prd_update_at,
    updatedBy: row.prd_update_by,
    updatedByName: userFullName(row.updated_by_user),
  };
};

const toDetailDto = (row) => ({
  ...toDto(row),
  ingredients: row.tbl_product_ingredients.map((i) => ({ name: i.pin_name, concentration: i.pin_concentration })),
  routeIds: row.tbl_product_routes.map((r) => r.adr_id),
  routeNames: row.tbl_product_routes.map((r) => r.tbl_administration_routes.adr_name),
  barcodes: (row.tbl_product_barcodes ?? []).map((b) => b.pbc_code),
});

/**
 * Filtro "código": el código del producto contiene el texto, o el texto leído es uno de sus códigos
 * de barras (la pistola escribe en el mismo buscador).
 */
const codeFilter = (code) => {
  const byCode = containsFilter("prd_code", code);
  if (!byCode) return null;
  const barcode = parseBarcode(code).code;
  return barcode ? { OR: [byCode, { tbl_product_barcodes: { some: { pbc_code: barcode } } }] } : byCode;
};

/**
 * Filtros y orden del listado. Los usa el listado paginado y el reporte (DEC-027): no hay un segundo
 * camino de filtrado.
 */
export const productListQuery = ({ staId, sortField, sortOrder, code, name, ptyId, catId, braId, labId, usage, prdId }) => {
  const where = filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
    codeFilter(code),
    containsFilter("prd_name", name),
    idFilter("pty_id", ptyId),
    idFilter("cat_id", catId),
    idFilter("bra_id", braId),
    idFilter("lab_id", labId),
    usage ? { prd_usage: usage } : null,
    idFilter("prd_id", prdId),
  ]);
  return {
    where,
    whereWithStatus: staId ? { AND: [where, { sta_id: staId }] } : where,
    orderBy: resolveOrderBy(PRODUCT_SORT_FIELDS, sortField, sortOrder, "name"),
  };
};

export const paginationProducts = async ({ first, rows, page, limit, ...filters }) => {
  const { where, whereWithStatus, orderBy } = productListQuery(filters);
  const [result, statusCounts] = await Promise.all([
    paginate(prisma.tbl_products, { where: whereWithStatus, select: LIST_SELECT, orderBy }, { first, rows, page, limit }),
    countByStatus(prisma.tbl_products, where),
  ]);
  return { ...result, results: result.results.map(toDto), statusCounts };
};

/**
 * Opciones de los desplegables del listado (DEC-040): tipos, categorías y usos que tienen productos
 * entre los que dejan pasar los demás filtros, con su conteo.
 */
export const getProductFilterOptions = async ({ first, rows, page, limit, sortField, sortOrder, ...filters }) => {
  const whereWithout = (key) => productListQuery(withoutFilters(filters, [key])).whereWithStatus;
  const [types, categories, usages] = await Promise.all([
    countBy(prisma.tbl_products, whereWithout("ptyId"), "pty_id"),
    countBy(prisma.tbl_products, whereWithout("catId"), "cat_id"),
    countBy(prisma.tbl_products, whereWithout("usage"), "prd_usage"),
  ]);
  const categoryIds = [...new Set([...categories.keys(), ...(filters.catId ? [filters.catId] : [])])];
  const categoryRows = await prisma.tbl_categories.findMany({ where: { cat_id: { in: categoryIds } }, select: { cat_id: true, cat_name: true } });
  const categoryNames = new Map(categoryRows.map((row) => [row.cat_id, row.cat_name]));
  return {
    ptyId: facetOptions(types, (id) => productTypeById(id)?.name, filters.ptyId),
    catId: facetOptions(categories, (id) => categoryNames.get(id), filters.catId),
    usage: facetOptions(usages, (usage) => USAGE_NAMES[usage], filters.usage),
  };
};

// — Reporte (DEC-027): mismos filtros que el listado, sin paginar, con tope. —

const EXPORT_COLUMNS = Object.freeze([
  { header: "Código", key: "code", width: 12 },
  { header: "Nombre", key: "name", width: 34, wrap: true },
  { header: "Descripción", key: "description", width: 40, wrap: true },
  { header: "Tipo", key: "typeName", width: 16 },
  { header: "Categoría", key: "categoryName", width: 18 },
  { header: "Marca", key: "brandName", width: 16 },
  { header: "Laboratorio", key: "laboratoryName", width: 16 },
  { header: "Referencia", key: "reference", width: 14 },
  { header: "Registro sanitario", key: "sanitaryRegistration", width: 20 },
  { header: "Uso", key: "usageName", width: 11 },
  { header: "Unidad de venta", key: "saleUnitName", width: 13 },
  { header: "Contenido", key: "contentText", width: 16 },
  { header: "Precio", key: "salePrice", width: 13, type: "money" },
  { header: "IVA", key: "vatText", width: 8 },
  { header: "Maneja lote", key: "tracksLot", width: 8, type: "boolean" },
  { header: "Maneja vencimiento", key: "tracksExpiry", width: 11, type: "boolean" },
  { header: "Estéril", key: "isSterile", width: 8, type: "boolean" },
  { header: "Cadena de frío", key: "coldChain", width: 9, type: "boolean" },
  { header: "Forma farmacéutica", key: "pharmaceuticalFormName", width: 16 },
  { header: "Principios activos", key: "ingredientsText", width: 30, wrap: true },
  { header: "Vías", key: "routesText", width: 14 },
  { header: "Códigos de barras", key: "barcodesText", width: 20, wrap: true },
  { header: "Estado", key: "statusName", width: 10 },
]);

const toExportRow = (row) => {
  const dto = toDetailDto(row);
  return {
    ...dto,
    contentText: dto.contentQuantity ? `${dto.contentQuantity} ${dto.contentName ?? ""}`.trim() : "",
    vatText: dto.hasVat ? `${dto.vatRate} %` : "No",
    ingredientsText: ingredientsText(dto.ingredients),
    routesText: dto.routeNames.join(", "),
    barcodesText: dto.barcodes.join(", "),
  };
};

/** Los filtros del reporte en palabras, para el encabezado. */
const describeFilters = async ({ code, name, ptyId, catId, braId, labId, usage, staId }) => {
  const nameOf = async (model, idColumn, nameColumn, id) =>
    id ? (await prisma[model].findUnique({ where: { [idColumn]: id }, select: { [nameColumn]: true } }))?.[nameColumn] ?? `#${id}` : null;
  const entries = [
    ["Código", code],
    ["Nombre", name],
    ["Tipo", ptyId ? productTypeById(ptyId)?.name : null],
    ["Categoría", await nameOf("tbl_categories", "cat_id", "cat_name", catId)],
    ["Marca", await nameOf("tbl_brands", "bra_id", "bra_name", braId)],
    ["Laboratorio", await nameOf("tbl_laboratories", "lab_id", "lab_name", labId)],
    ["Uso", usage ? USAGE_NAMES[usage] : null],
    ["Estado", staId ? STATUS_NAMES[staId] : null],
  ];
  return entries.filter(([, value]) => value).map(([label, value]) => ({ label, value: String(value) }));
};

export const exportProducts = async ({ format, first, rows, page, limit, ...filters }) => {
  const { whereWithStatus, orderBy } = productListQuery(filters);
  const found = await findExportRows(prisma.tbl_products, { where: whereWithStatus, select: DETAIL_SELECT, orderBy });
  return renderExport({
    format,
    title: "Productos",
    columns: EXPORT_COLUMNS,
    rows: found.map(toExportRow),
    filters: await describeFilters(filters),
  });
};


export const getProduct = async (prdId) => {
  const row = await prisma.tbl_products.findFirst({ where: { prd_id: prdId, sta_id: { not: DELETED_STATUS } }, select: DETAIL_SELECT });
  if (!row) throw notFound(NOT_FOUND);
  return toDetailDto(row);
};

/**
 * Marca, laboratorio y registro sanitario del producto: la línea de compra los propone para el lote
 * (DESGLOSE_LOTE_MARCA_REGISTRO).
 */
const IDENTITY_SELECT = Object.freeze({
  bra_id: true,
  lab_id: true,
  prd_sanitary_registration: true,
  tbl_brands: { select: { bra_name: true } },
  tbl_laboratories: { select: { lab_name: true } },
});
const identityDto = (row) => ({
  braId: row.bra_id ?? null,
  brandName: row.tbl_brands?.bra_name ?? null,
  labId: row.lab_id ?? null,
  laboratoryName: row.tbl_laboratories?.lab_name ?? null,
  sanitaryRegistration: row.prd_sanitary_registration ?? null,
});

/** Lo que la línea de compra necesita saber de un producto (selector y lector de facturas). */
export const PRODUCT_OPTION_SELECT = Object.freeze({
  prd_id: true,
  prd_code: true,
  prd_name: true,
  sta_id: true,
  pty_id: true,
  prd_tracks_lot: true,
  prd_tracks_expiry: true,
  prd_sale_price: true,
  prd_profit_percent: true,
  ...IDENTITY_SELECT,
});

/** Opción de producto con la forma del selector, a partir de una fila con PRODUCT_OPTION_SELECT. */
export const toProductOption = (row) => {
  const type = productTypeById(row.pty_id);
  return {
    value: row.prd_id,
    label: `${row.prd_code} · ${row.prd_name}`,
    staId: row.sta_id,
    code: row.prd_code,
    name: row.prd_name,
    tracksLot: row.prd_tracks_lot,
    tracksExpiry: row.prd_tracks_expiry,
    usesSerial: Boolean(type?.usesSerial),
    tracksStock: Boolean(type?.tracksStock),
    salePrice: moneyText(row.prd_sale_price),
    profitPercent: percentText(row.prd_profit_percent),
    ...identityDto(row),
  };
};

/**
 * Selector (DEC-018): solo activos, más includeId si no está eliminado; sin paginar, tope fijo. Con
 * `search`, los que tienen el texto en el código o el nombre, o ese código de barras (buscador de las
 * líneas de compra). Trae lo que la línea necesita saber del producto.
 */
const MAX_SEARCH_WORDS = 8;

export const getProductsSelect = async ({ includeId, search }) => {
  const text = typeof search === "string" ? search.trim() : "";
  const barcode = text ? parseBarcode(text).code : "";
  // El nombre se busca por palabras, en cualquier orden ("rollo gasa" encuentra "GASA ROLLO…").
  const words = text.split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS);
  const byName = words.length > 1 ? { AND: words.map((w) => ({ prd_name: { contains: w } })) } : { prd_name: { contains: text } };
  const matches = text ? { OR: [{ prd_code: { contains: text } }, byName, ...(barcode ? [{ tbl_product_barcodes: { some: { pbc_code: barcode } } }] : [])] } : {};
  const rows = await prisma.tbl_products.findMany({
    where: { OR: [{ sta_id: ACTIVE_STATUS, ...matches }, ...(includeId ? [{ prd_id: includeId, sta_id: { not: DELETED_STATUS } }] : [])] },
    select: PRODUCT_OPTION_SELECT,
    orderBy: { prd_name: "asc" },
    take: MAX_ROWS,
  });
  return rows.map(toProductOption);
};

/** Tipos de producto con sus indicadores: el formulario los usa para mostrar u ocultar campos. */
export const getProductTypes = () =>
  Object.values(PRODUCT_TYPES).map((t) => ({
    ptyId: t.id,
    key: t.key,
    name: t.name,
    usesSerial: t.usesSerial,
    isMedication: t.isMedication,
    tracksStock: t.tracksStock,
    defaultTracksLot: t.defaultTracksLot,
    defaultTracksExpiry: t.defaultTracksExpiry,
  }));

// — Referencias a catálogos: se bloquean junto con el producto y deben estar disponibles. —

const REFERENCES = Object.freeze([
  { lock: "CATEGORIA", model: "tbl_categories", idColumn: "cat_id", unavailable: "La categoría seleccionada no está disponible. Elige otra.", pick: (d) => [d.cat_id] },
  { lock: "MARCA", model: "tbl_brands", idColumn: "bra_id", unavailable: "La marca seleccionada no está disponible. Elige otra.", pick: (d) => [d.bra_id] },
  { lock: "LABORATORIO", model: "tbl_laboratories", idColumn: "lab_id", unavailable: "El laboratorio seleccionado no está disponible. Elige otro.", pick: (d) => [d.lab_id] },
  {
    lock: "PRESENTACION",
    model: "tbl_presentations",
    idColumn: "prs_id",
    unavailable: "La presentación seleccionada no está disponible. Elige otra.",
    pick: (d) => [d.prd_sale_unit_prs_id, d.prd_content_prs_id],
  },
  { lock: "FORMA_FARMACEUTICA", model: "tbl_pharmaceutical_forms", idColumn: "phf_id", unavailable: "La forma farmacéutica seleccionada no está disponible. Elige otra.", pick: (d) => [d.phf_id] },
  { lock: "VIA_ADMINISTRACION", model: "tbl_administration_routes", idColumn: "adr_id", unavailable: "La vía de administración seleccionada no está disponible. Elige otra.", pick: (_d, r) => r },
]);

const referencedIds = (ref, data, routeIds) => [...new Set(ref.pick(data, routeIds).filter((id) => id !== null && id !== undefined))];

const lockPlan = (prdId, data, routeIds) => {
  const plan = prdId ? { PRODUCTO: prdId } : {};
  for (const ref of REFERENCES) {
    const ids = referencedIds(ref, data, routeIds);
    if (ids.length) plan[ref.lock] = ids;
  }
  return plan;
};

/**
 * Cada catálogo referenciado existe y está activo. Un inactivo solo se acepta si el producto ya lo
 * tenía (el selector lo muestra con includeId); un eliminado nunca.
 */
const assertReferences = async (tx, data, routeIds, before) => {
  for (const ref of REFERENCES) {
    const ids = referencedIds(ref, data, routeIds);
    if (!ids.length) continue;
    const kept = new Set(before ? referencedIds(ref, before.data, before.routeIds) : []);
    const rows = await tx[ref.model].findMany({ where: { [ref.idColumn]: { in: ids } }, select: { [ref.idColumn]: true, sta_id: true } });
    const status = new Map(rows.map((row) => [row[ref.idColumn], row.sta_id]));
    for (const id of ids) {
      const sta = status.get(id);
      const available = sta === ACTIVE_STATUS || (sta !== undefined && sta !== DELETED_STATUS && kept.has(id));
      if (!available) throw httpError(400, ref.unavailable);
    }
  }
};

const assertCodeAvailable = async (tx, code, exceptId) => {
  const duplicate = await tx.tbl_products.findFirst({
    where: { prd_code: code, sta_id: { not: DELETED_STATUS }, ...(exceptId ? { prd_id: { not: exceptId } } : {}) },
    select: { prd_id: true },
  });
  if (duplicate) throw httpError(409, DUPLICATE_CODE);
};

/** Los principios activos se reemplazan enteros (no tienen clave natural); las vías, por diferencia. */
const syncChildren = async (tx, prdId, ingredients, routeIds, currentRouteIds) => {
  await tx.tbl_product_ingredients.deleteMany({ where: { prd_id: prdId } });
  if (ingredients.length) {
    await tx.tbl_product_ingredients.createMany({
      data: ingredients.map((item, index) => ({ prd_id: prdId, pin_name: item.name, pin_concentration: item.concentration, pin_order: index + 1 })),
    });
  }
  const toDelete = currentRouteIds.filter((id) => !routeIds.includes(id));
  const toInsert = routeIds.filter((id) => !currentRouteIds.includes(id));
  if (toDelete.length) await tx.tbl_product_routes.deleteMany({ where: { prd_id: prdId, adr_id: { in: toDelete } } });
  if (toInsert.length) await tx.tbl_product_routes.createMany({ data: toInsert.map((adr_id) => ({ prd_id: prdId, adr_id })) });
};

/** Vista auditable: columnas más los hijos como texto. */
const auditView = (data, ingredients, routeIds, barcodes) => ({
  ...data,
  prd_sale_price: moneyText(data.prd_sale_price),
  prd_profit_percent: percentText(data.prd_profit_percent),
  prd_vat_rate: percentText(data.prd_vat_rate),
  ingredients: ingredientsText(ingredients),
  routes: routeIds.join(","),
  barcodes: barcodes.join(", "),
});

/** Ningún código de la lista es de otro producto (INV-I7): 409 con el código y el producto dueño. */
const assertBarcodesAvailable = async (tx, codes, prdId) => {
  if (!codes.length) return;
  const taken = await tx.tbl_product_barcodes.findFirst({
    where: { pbc_code: { in: codes }, ...(prdId ? { prd_id: { not: prdId } } : {}) },
    select: { pbc_code: true, tbl_products: { select: { prd_code: true } } },
  });
  if (taken) throw httpError(409, barcodeTakenMessage(taken.pbc_code, taken.tbl_products.prd_code));
};

/** Los códigos de barras se sincronizan por diferencia: los que se quedan conservan su autoría. */
const syncBarcodes = async (tx, prdId, codes, currentCodes, ctx) => {
  const toDelete = currentCodes.filter((code) => !codes.includes(code));
  const toInsert = codes.filter((code) => !currentCodes.includes(code));
  if (toDelete.length) await tx.tbl_product_barcodes.deleteMany({ where: { prd_id: prdId, pbc_code: { in: toDelete } } });
  if (toInsert.length) await tx.tbl_product_barcodes.createMany({ data: toInsert.map((pbc_code) => ({ prd_id: prdId, pbc_code, pbc_create_by: ctx.useId })) });
};

const idempotencyTarget = {
  model: "tbl_products",
  keyField: "prd_idempotency_key",
  hashField: "prd_idempotency_hash",
  ownerField: "prd_create_by",
  replay: (row) => ({ message: "Producto creado.", prdId: row.prd_id }),
};

const loadCurrent = async (tx, prdId) => {
  const before = await tx.tbl_products.findUnique({
    where: { prd_id: prdId },
    include: { tbl_product_ingredients: { orderBy: { pin_order: "asc" } }, tbl_product_routes: true, tbl_product_barcodes: { orderBy: { pbc_id: "asc" } } },
  });
  if (!before || before.sta_id === DELETED_STATUS) throw notFound(NOT_FOUND);
  const ingredients = before.tbl_product_ingredients.map((i) => ({ name: i.pin_name, concentration: i.pin_concentration }));
  const routeIds = before.tbl_product_routes.map((r) => r.adr_id).sort((a, b) => a - b);
  const barcodes = (before.tbl_product_barcodes ?? []).map((b) => b.pbc_code);
  return { data: before, ingredients, routeIds, barcodes };
};

/** Crea (prdId 0 o ausente) o edita. `save` no toca el estado (DEC-020). */
export const saveProduct = async ({ prdId, input, ctx, idempotencyKey }) => {
  const { data, ingredients, routeIds, barcodes } = resolveProduct(input);

  if (!prdId) {
    return runIdempotent({
      target: idempotencyTarget,
      key: idempotencyKey,
      ownerId: ctx.useId,
      payload: auditView(data, ingredients, routeIds, barcodes),
      execute: (idempotencyData) =>
        withLockedTransaction(lockPlan(0, data, routeIds), async (tx) => {
          await assertReferences(tx, data, routeIds, null);
          await assertCodeAvailable(tx, data.prd_code);
          await assertBarcodesAvailable(tx, barcodes, 0);
          const created = await tx.tbl_products.create({
            data: { ...data, ...idempotencyData, sta_id: ACTIVE_STATUS, prd_create_by: ctx.useId, prd_update_by: ctx.useId },
            select: { prd_id: true },
          });
          await syncChildren(tx, created.prd_id, ingredients, routeIds, []);
          await syncBarcodes(tx, created.prd_id, barcodes, [], ctx);
          await writeAudit(tx, {
            entity: AUDIT_ENTITIES.PRODUCT,
            recordId: created.prd_id,
            operation: AUDIT_OPERATIONS.CREATE,
            ctx,
            changes: diffFields({}, { ...auditView(data, ingredients, routeIds, barcodes), sta_id: ACTIVE_STATUS }, AUDITED_FIELDS),
          });
          return { message: "Producto creado.", prdId: created.prd_id };
        }),
    });
  }

  return withLockedTransaction(
    lockPlan(prdId, data, routeIds),
    async (tx) => {
      const before = await loadCurrent(tx, prdId);
      if (before.data.pty_id !== data.pty_id) throw httpError(400, MESSAGES.typeChanged);
      await assertReferences(tx, data, routeIds, before);
      await assertCodeAvailable(tx, data.prd_code, prdId);
      await assertBarcodesAvailable(tx, barcodes, prdId);
      await tx.tbl_products.update({ where: { prd_id: prdId }, data: { ...data, prd_update_by: ctx.useId } });
      await syncChildren(tx, prdId, ingredients, routeIds, before.routeIds);
      await syncBarcodes(tx, prdId, barcodes, before.barcodes, ctx);
      const changes = diffFields(
        auditView(before.data, before.ingredients, before.routeIds, before.barcodes),
        auditView(data, ingredients, routeIds, barcodes),
        AUDITED_FIELDS
      );
      if (changes.length) {
        await writeAudit(tx, { entity: AUDIT_ENTITIES.PRODUCT, recordId: prdId, operation: AUDIT_OPERATIONS.UPDATE, ctx, changes });
      }
      return { message: "Producto actualizado." };
    },
    { idempotent: true }
  );
};

export const changeStatusProduct = ({ prdId, staId, ctx }) =>
  withLockedTransaction(
    { PRODUCTO: prdId },
    async (tx) => {
      const before = await tx.tbl_products.findUnique({ where: { prd_id: prdId } });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(NOT_FOUND);
      if (before.sta_id === staId) return { message: "El producto ya tenía ese estado." };
      await tx.tbl_products.update({ where: { prd_id: prdId }, data: { sta_id: staId, prd_update_by: ctx.useId } });
      await writeAudit(tx, {
        entity: AUDIT_ENTITIES.PRODUCT,
        recordId: prdId,
        operation: AUDIT_OPERATIONS.CHANGE_STATUS,
        ctx,
        changes: diffFields(before, { sta_id: staId }, AUDITED_FIELDS),
      });
      return { message: staId === ACTIVE_STATUS ? "Producto activado." : "Producto desactivado." };
    },
    { idempotent: true }
  );

/**
 * Eliminación lógica con evidencia (DEC-006). Se rechaza el producto con lotes o con líneas en compras
 * no eliminadas (spec del catálogo, regla 2). Sus códigos de barras se borran para liberarlos; la
 * bitácora guarda cuáles tenía (SPEC_COMPRAS).
 */
export const deleteProduct = ({ prdId, ctx }) =>
  withLockedTransaction({ PRODUCTO: prdId }, async (tx) => {
    const before = await tx.tbl_products.findUnique({ where: { prd_id: prdId }, include: { tbl_product_barcodes: { orderBy: { pbc_id: "asc" } } } });
    if (!before || before.sta_id === DELETED_STATUS) throw notFound(NOT_FOUND);
    const [lots, lines] = await Promise.all([
      tx.tbl_inventory_lots.count({ where: { prd_id: prdId } }),
      tx.tbl_purchase_lines.count({ where: { prd_id: prdId, tbl_purchases: { sta_id: { not: DELETED_STATUS } } } }),
    ]);
    if (lots > 0 || lines > 0) throw httpError(409, HAS_MOVEMENTS);
    const barcodes = (before.tbl_product_barcodes ?? []).map((b) => b.pbc_code);
    if (barcodes.length) await tx.tbl_product_barcodes.deleteMany({ where: { prd_id: prdId } });
    await tx.tbl_products.update({
      where: { prd_id: prdId },
      data: { sta_id: DELETED_STATUS, prd_delete_by: ctx.useId, prd_delete_at: new Date(), prd_update_by: ctx.useId },
    });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.PRODUCT,
      recordId: prdId,
      operation: AUDIT_OPERATIONS.DELETE,
      ctx,
      changes: diffFields({ ...before, barcodes: barcodes.join(", ") }, { sta_id: DELETED_STATUS, barcodes: "" }, AUDITED_FIELDS),
    });
    return { message: "Producto eliminado." };
  });

// — Códigos de barras al comprar y vender (SPEC_COMPRAS, "Lector") —

const BARCODE_PRODUCT_SELECT = Object.freeze({
  prd_id: true,
  prd_code: true,
  prd_name: true,
  pty_id: true,
  prd_tracks_lot: true,
  prd_tracks_expiry: true,
  prd_vat_rate: true,
  prd_sale_price: true,
  prd_profit_percent: true,
  sta_id: true,
  ...IDENTITY_SELECT,
});

/** Lo que necesita una línea de compra o de venta para agregar el producto leído. */
const toScanDto = (row, read) => {
  const type = productTypeById(row.pty_id);
  return {
    prdId: row.prd_id,
    code: row.prd_code,
    name: row.prd_name,
    tracksLot: row.prd_tracks_lot,
    tracksExpiry: row.prd_tracks_expiry,
    usesSerial: Boolean(type?.usesSerial),
    tracksStock: Boolean(type?.tracksStock),
    vatRate: percentText(row.prd_vat_rate),
    salePrice: moneyText(row.prd_sale_price),
    profitPercent: percentText(row.prd_profit_percent),
    barcode: read.code,
    lotNumber: row.prd_tracks_lot ? read.lotNumber : null,
    expiryDate: row.prd_tracks_expiry ? read.expiryDate : null,
    serial: type?.usesSerial ? read.serial : null,
    ...identityDto(row),
  };
};

/** Interpreta lo leído y devuelve el producto activo dueño del código, con el lote y el vencimiento del GS1. */
export const getProductByBarcode = async ({ code }) => {
  const read = parseBarcode(code);
  if (!read.code) throw httpError(400, "Lee o escribe un código de barras.");
  // Un EAN escrito a mano con un dígito equivocado se avisa al leerlo, no al guardar.
  if (read.isGtin && !isValidGtin(read.code)) throw httpError(400, invalidBarcodeMessage(String(code).trim()));
  const found = await prisma.tbl_product_barcodes.findUnique({
    where: { pbc_code: read.code },
    select: { tbl_products: { select: BARCODE_PRODUCT_SELECT } },
  });
  const product = found?.tbl_products;
  // `data.code`: el código ya interpretado, para que la pantalla lo muestre o lo asigne.
  if (!product || product.sta_id === DELETED_STATUS) throw httpError(404, `Ningún producto tiene el código ${read.code}.`, { code: read.code });
  if (product.sta_id !== ACTIVE_STATUS) {
    throw httpError(409, `El producto ${product.prd_code} está inactivo.`, { code: read.code, prdId: product.prd_id, productCode: product.prd_code });
  }
  return toScanDto(product, read);
};

/** Asocia un código leído a un producto desde la compra, sin abrir el producto. */
export const addProductBarcode = ({ prdId, code, ctx }) =>
  withLockedTransaction(
    { PRODUCTO: prdId },
    async (tx) => {
      const barcode = resolveBarcode(code);
      const before = await tx.tbl_products.findUnique({
        where: { prd_id: prdId },
        select: { ...BARCODE_PRODUCT_SELECT, tbl_product_barcodes: { select: { pbc_code: true }, orderBy: { pbc_id: "asc" } } },
      });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(NOT_FOUND);
      const current = before.tbl_product_barcodes.map((b) => b.pbc_code);
      const read = parseBarcode(code);
      if (current.includes(barcode)) return { message: "El producto ya tenía ese código de barras.", product: toScanDto(before, read) };
      await assertBarcodesAvailable(tx, [barcode], prdId);
      if (current.length >= MAX_BARCODES_PER_PRODUCT) throw httpError(400, `Un producto admite hasta ${MAX_BARCODES_PER_PRODUCT} códigos de barras.`);
      await syncBarcodes(tx, prdId, [...current, barcode], current, ctx);
      await writeAudit(tx, {
        entity: AUDIT_ENTITIES.PRODUCT,
        recordId: prdId,
        operation: AUDIT_OPERATIONS.UPDATE,
        ctx,
        changes: [{ field: "barcodes", oldValue: current.join(", "), newValue: [...current, barcode].join(", ") }],
      });
      return { message: `Código ${barcode} asignado a ${before.prd_code}.`, product: toScanDto(before, read) };
    },
    { idempotent: true }
  );

/** Proveedores del producto con su último costo (sección de solo lectura del producto). */
export const getProductSuppliers = async (prdId) => {
  const rows = await prisma.tbl_supplier_products.findMany({
    where: { prd_id: prdId },
    select: {
      spr_last_unit_cost: true,
      spr_last_vat_rate: true,
      spr_last_invoice_date: true,
      pur_id: true,
      tbl_suppliers: { select: { sup_id: true, sup_business_name: true, sup_document_number: true, sup_check_digit: true } },
    },
    orderBy: { spr_last_invoice_date: "desc" },
  });
  return rows.map((row) => ({
    supId: row.tbl_suppliers.sup_id,
    supplierName: row.tbl_suppliers.sup_business_name,
    lastUnitCost: moneyText(row.spr_last_unit_cost),
    lastVatRate: percentText(row.spr_last_vat_rate),
    lastInvoiceDate: row.spr_last_invoice_date.toISOString().slice(0, 10),
    purId: row.pur_id,
  }));
};

// — Precio de venta desde la compra y la venta (SPEC_PRECIO_GANANCIA) —

const PRICE_FIELDS = ["prd_sale_price", "prd_profit_percent"];

/** ¿El usuario puede cambiar el precio de venta desde la compra o la venta? (admin.products.editPrice) */
export const canEditSalePrice = (user) => hasEffectivePermission(user, PERMISSIONS.admin.products.editPrice);

/**
 * Pasa el precio y el porcentaje al producto, con bitácora (INV-P1). Una entrada por producto (la
 * primera gana si se repite). Solo escribe si algo cambió.
 * @param {{ prdId: number, price: import("@prisma/client").Prisma.Decimal, percent: import("@prisma/client").Prisma.Decimal|null }[]} entries
 */
export const applySalePrices = async (tx, entries, ctx) => {
  const byProduct = new Map();
  for (const entry of entries) if (!byProduct.has(entry.prdId)) byProduct.set(entry.prdId, entry);
  if (!byProduct.size) return 0;

  const current = await tx.tbl_products.findMany({
    where: { prd_id: { in: [...byProduct.keys()] } },
    select: { prd_id: true, prd_sale_price: true, prd_profit_percent: true },
  });
  let updated = 0;
  for (const row of current) {
    const entry = byProduct.get(row.prd_id);
    const before = { prd_sale_price: moneyText(row.prd_sale_price), prd_profit_percent: percentText(row.prd_profit_percent) };
    const after = { prd_sale_price: moneyText(entry.price), prd_profit_percent: percentText(entry.percent) };
    const changes = diffFields(before, after, PRICE_FIELDS);
    if (!changes.length) continue;
    await tx.tbl_products.update({
      where: { prd_id: row.prd_id },
      data: { prd_sale_price: toMoney(entry.price), prd_profit_percent: entry.percent === null ? null : toPercent(entry.percent), prd_update_by: ctx.useId },
    });
    await writeAudit(tx, { entity: AUDIT_ENTITIES.PRODUCT, recordId: row.prd_id, operation: AUDIT_OPERATIONS.UPDATE, ctx, changes });
    updated += 1;
  }
  return updated;
};
