// Leer la factura del proveedor desde una foto (DESGLOSE_LECTURA_FOTO, tarea 4). No escribe nada: arma
// una propuesta de compra que el usuario revisa en pantalla (SPEC_LECTURA_FACTURAS, "Revisión en
// pantalla"). Proveedor por su NIT (o el elegido), número de factura, y por renglón el producto (memoria
// del proveedor → código de barras → parecido del nombre), las unidades convertidas con la equivalencia
// guardada, el lote existente escrito como está guardado y los avisos. Al guardar, el servidor vuelve a
// validar todo (savePurchase).
import { prisma } from "../../../../common/configs/prismaClient.js";
import { ACTIVE_STATUS } from "../../../../common/constants/status.constants.js";
import { PRODUCT_TYPES } from "../../../../common/constants/productTypes.constants.js";
import { parseBarcode } from "../../../../common/utils/barcode.utils.js";
import { httpError } from "../../../../common/utils/httpError.utils.js";
import { convertUnitCost, isDiscountPercentInRange, isPercentInRange, moneyText, percentText } from "../../../../common/utils/money.utils.js";
import { imageMime } from "../../../app/settings/companyImages.js";
import { PRODUCT_OPTION_SELECT, toProductOption } from "../../../admin/products/products.service.js";
import { getProductLots } from "../purchases.service.js";
import { findInvoiceNumber, findPrintedDate, findSupplierId } from "./invoiceHeader.js";
import { aliasKey, bestByName, closestLearned, lotKey, MARKS } from "./productMatch.js";
import { InvoiceFileError, readInvoiceXml, XML_MESSAGES } from "./invoiceXml.js";
import { readInvoicePhoto } from "./ocrRunner.js";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_UNITS = 100_000;
// Columnas de la última foto de cada usuario: una segunda página sin títulos usa las de la primera.
const COLUMNS_TTL_MS = 10 * 60_000;
const lastColumns = new Map();

export const READING_MESSAGES = Object.freeze({
  noPhoto: "Elige una foto de la factura.",
  tooLarge: "La foto debe pesar máximo 5 MB.",
  invalid: "La foto debe ser JPG o PNG.",
  noTable: "No se encontró la tabla de productos en la foto.",
  noSupplier: "No se reconoció el proveedor: elígelo.",
  sumMismatch: "La suma de los renglones no coincide con el total impreso de la factura.",
  rowMismatch: "El renglón no cuadra con la factura.",
  deduced: "La cantidad se dedujo del total: revísala.",
  unchecked: "No se pudo comprobar el renglón con su total: revísalo.",
  noQuantity: "No se leyó la cantidad.",
  noUnitCost: "No se leyó el valor unitario.",
  units: "La cantidad no da entera con la equivalencia: revísala.",
  unitsRange: "La equivalencia debe ser un entero entre 1 y 100000.",
  quantity: "La cantidad debe ser un entero mayor que 0.",
  unitCost: "El valor unitario debe ser un número con hasta 2 decimales.",
});

const itemsWarning = (printed, read) => `La factura dice ${printed} renglones y se leyeron ${read}.`;
const unknownSupplier = (name, nit) => `El proveedor ${name ?? "de la factura"} (NIT ${nit}) no está registrado: créalo o elígelo.`;
const lotExpiryWarning = (lot, saved, read) => `El lote ${lot} ya está registrado con vencimiento ${saved}; la factura dice ${read}.`;

/** La foto llega como bytes; se valida por su firma, no por el encabezado de la petición. */
export const assertPhoto = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw httpError(400, READING_MESSAGES.noPhoto);
  if (buffer.length > MAX_PHOTO_BYTES) throw httpError(400, READING_MESSAGES.tooLarge);
  if (!imageMime(buffer)) throw httpError(400, READING_MESSAGES.invalid);
};

/** Número leído (de la foto) o texto numérico (del XML), no negativo. */
const isReadNumber = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0) || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value));
/** Número leído → texto de importe con 2 decimales (o null). */
const amountText = (value) => (isReadNumber(value) ? moneyText(String(value)) : null);
const percentOrZero = (value) => (isReadNumber(value) && isPercentInRange(String(value)) && isDiscountPercentInRange(String(value)) ? percentText(String(value)) : "0.00");
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;

/**
 * Cantidad y costo en unidades del producto. Sin equivalencia (1 = 1), los mismos. Si la cantidad no da
 * entera, null: el renglón queda con los datos de la factura y un aviso.
 */
export const convertLine = ({ quantity, unitCost, invoiceUnits = 1, productUnits = 1 }) => {
  if (!isPositiveInteger(invoiceUnits) || !isPositiveInteger(productUnits) || invoiceUnits > MAX_UNITS || productUnits > MAX_UNITS) {
    throw httpError(400, READING_MESSAGES.unitsRange);
  }
  if (invoiceUnits === 1 && productUnits === 1) return { quantity, unitCost };
  const scaled = quantity === null ? null : quantity * productUnits;
  if (scaled === null || scaled % invoiceUnits !== 0) return null;
  return { quantity: scaled / invoiceUnits, unitCost: unitCost === null ? null : convertUnitCost(unitCost, invoiceUnits, productUnits).toFixed(2) };
};

/** Ruta pura de la pantalla: la equivalencia que puso el usuario al elegir el producto a mano. */
export const convertInvoiceUnits = ({ quantity, unitCost, invoiceUnits, productUnits }) => {
  if (!isPositiveInteger(quantity)) throw httpError(400, READING_MESSAGES.quantity);
  const converted = convertLine({ quantity, unitCost, invoiceUnits, productUnits });
  if (!converted) throw httpError(400, READING_MESSAGES.units);
  return converted;
};

const purchasableProducts = async () => {
  const stockTypes = Object.values(PRODUCT_TYPES)
    .filter((t) => t.tracksStock)
    .map((t) => t.id);
  const rows = await prisma.tbl_products.findMany({ where: { sta_id: ACTIVE_STATUS, pty_id: { in: stockTypes } }, select: PRODUCT_OPTION_SELECT });
  return new Map(rows.map((row) => [row.prd_id, toProductOption(row)]));
};

export const activeSuppliers = async () =>
  (
    await prisma.tbl_suppliers.findMany({
      where: { sta_id: ACTIVE_STATUS },
      select: { sup_id: true, sup_document_number: true, sup_check_digit: true, sup_business_name: true },
    })
  ).map((s) => ({ supId: s.sup_id, documentNumber: s.sup_document_number, checkDigit: s.sup_check_digit, name: s.sup_business_name }));

const previousInvoiceNumbers = async (supId) =>
  (
    await prisma.tbl_purchases.findMany({
      where: { sup_id: supId },
      select: { pur_invoice_number: true },
      orderBy: { pur_id: "desc" },
      take: 20,
    })
  ).map((p) => p.pur_invoice_number);

/** Descripción del renglón tal como se muestra y se aprende. */
const descriptionOf = (row) => (row.desc || row.text || "").trim().slice(0, 300);

/**
 * Lo aprendido del proveedor (por la descripción, nunca por su código): la descripción exacta por su
 * clave y la lista completa para buscar la más parecida.
 */
const learnedOf = async (supId) => {
  if (!supId) return { byKey: new Map(), list: [] };
  const list = await prisma.tbl_supplier_product_aliases.findMany({
    where: { sup_id: supId, spa_key: { startsWith: "D:" } },
    select: { spa_key: true, spa_description: true, prd_id: true, spa_invoice_units: true, spa_product_units: true },
  });
  return { byKey: new Map(list.map((a) => [a.spa_key, a])), list };
};

/**
 * Código de barras estándar (GTIN) del renglón: solo el que declara el XML. El código que imprime el
 * proveedor es suyo y no se usa para reconocer.
 */
const barcodeOf = (row) => (row.barcode ? parseBarcode(String(row.barcode).replace(/\s/g, "")).code : null);

/** Productos con el código de barras estándar de los renglones. */
const productsByBarcode = async (rows) => {
  const codes = [...new Set(rows.map(barcodeOf).filter(Boolean))];
  if (!codes.length) return new Map();
  const found = await prisma.tbl_product_barcodes.findMany({ where: { pbc_code: { in: codes } }, select: { pbc_code: true, prd_id: true } });
  return new Map(found.map((b) => [b.pbc_code, b.prd_id]));
};

/**
 * Producto del renglón y cómo se reconoció, todo por el nombre: la misma descripción ya aprendida del
 * proveedor → Reconocido; el código de barras estándar del XML → Reconocido; una descripción casi igual a
 * una aprendida → Sugerido con ese producto; el nombre del catálogo más parecido → Sugerido.
 */
const recognize = (row, { learned, barcodes, products }) => {
  const description = descriptionOf(row);
  const exact = learned.byKey.get(aliasKey(description));
  if (exact && products.has(exact.prd_id)) return { mark: MARKS.RECOGNIZED, prdId: exact.prd_id, alias: exact };
  const barcode = barcodeOf(row);
  if (barcode && products.has(barcodes.get(barcode))) return { mark: MARKS.RECOGNIZED, prdId: barcodes.get(barcode), alias: null };
  const near = closestLearned(description, learned.list.filter((a) => products.has(a.prd_id)));
  if (near) return { mark: MARKS.SUGGESTED, prdId: near.alias.prd_id, alias: near.alias, score: near.score };
  const best = bestByName(description, [...products.values()].map((p) => ({ prdId: p.value, name: p.name })));
  if (best) return { mark: MARKS.SUGGESTED, prdId: best.prdId, alias: null, score: best.score };
  return { mark: MARKS.NONE, prdId: null, alias: null };
};

const FLAG_WARNINGS = Object.freeze({ alerta: READING_MESSAGES.rowMismatch, deducido: READING_MESSAGES.deduced, "sin comprobar": READING_MESSAGES.unchecked });

/** Lote ya recibido del producto con el mismo texto sin separadores: se propone como está guardado. */
const proposeLot = async (row, product, lotsCache) => {
  if (!product?.tracksLot || !row.lot) return { lotNumber: row.lot || "", expiryDate: product?.tracksExpiry ? (row.exp ?? "") : "", lot: null, warning: null };
  if (!lotsCache.has(product.value)) lotsCache.set(product.value, getProductLots({ prdId: product.value }));
  const lots = await lotsCache.get(product.value);
  const known = lots.find((l) => lotKey(l.lotNumber) === lotKey(row.lot));
  if (!known) return { lotNumber: row.lot, expiryDate: product.tracksExpiry ? (row.exp ?? "") : "", lot: null, warning: null };
  const warning = row.exp && known.expiryDate && row.exp !== known.expiryDate ? lotExpiryWarning(known.lotNumber, known.expiryDate, row.exp) : null;
  return { lotNumber: known.lotNumber, expiryDate: known.expiryDate ?? row.exp ?? "", lot: known, warning };
};

const buildRow = async (row, context) => {
  const match = recognize(row, context);
  const product = match.prdId ? context.products.get(match.prdId) : null;
  const read = { quantity: isPositiveInteger(row.qty) ? row.qty : null, unitCost: amountText(row.unit) };
  const warnings = [];
  if (FLAG_WARNINGS[row.flag]) warnings.push(FLAG_WARNINGS[row.flag]);
  warnings.push(...(row.extraWarnings ?? []));
  if (read.quantity === null && !row.extraWarnings?.length) warnings.push(READING_MESSAGES.noQuantity);
  if (read.unitCost === null) warnings.push(READING_MESSAGES.noUnitCost);

  const invoiceUnits = match.alias?.spa_invoice_units ?? 1;
  const productUnits = match.alias?.spa_product_units ?? 1;
  let converted = convertLine({ ...read, invoiceUnits, productUnits });
  if (!converted) {
    warnings.push(READING_MESSAGES.units);
    converted = read;
  }
  const lot = match.mark === MARKS.NONE ? { lotNumber: row.lot || "", expiryDate: row.exp ?? "", lot: null, warning: null } : await proposeLot(row, product, context.lotsCache);
  if (lot.warning) warnings.push(lot.warning);
  const description = descriptionOf(row);
  return {
    mark: match.mark,
    text: row.text,
    code: row.code || "",
    description,
    product,
    score: match.score ?? null,
    quantity: converted.quantity,
    unitCost: converted.unitCost,
    discountPercent: percentOrZero(row.disc),
    vatRate: percentText(String(row.iva ?? 0)),
    lotNumber: lot.lotNumber,
    expiryDate: lot.expiryDate || "",
    lot: lot.lot,
    invoice: { quantity: read.quantity, unitCost: read.unitCost, total: amountText(row.total) },
    source: { key: aliasKey(description), description: description || "(sin descripción)", invoiceUnits, productUnits },
    warnings,
  };
};

/**
 * Propuesta de compra con los renglones leídos (de la foto o del XML): productos, equivalencias, lotes,
 * avisos y el resumen. `warnings` trae los avisos del documento que ya conoce quien leyó.
 */
const buildProposal = async ({ supplier, rows: readRows, invoiceNumber, printedDate, warnings }) => {
  const [products, learned, barcodes] = await Promise.all([purchasableProducts(), learnedOf(supplier?.supId), productsByBarcode(readRows)]);
  const context = { products, learned, barcodes, lotsCache: new Map() };
  const rows = [];
  for (const row of readRows) rows.push(await buildRow(row, context));
  const count = (mark) => rows.filter((r) => r.mark === mark).length;
  return {
    supId: supplier?.supId ?? null,
    supplierName: supplier?.name ?? null,
    invoiceNumber,
    printedDate,
    rows,
    warnings,
    summary: { rows: rows.length, recognized: count(MARKS.RECOGNIZED), suggested: count(MARKS.SUGGESTED), none: count(MARKS.NONE) },
  };
};

/** Aviso de suma y de número de renglones, comunes a la foto y al XML. */
const totalsWarnings = ({ items, sum }, rowCount) => {
  const warnings = [];
  if (items !== null && items !== rowCount) warnings.push(itemsWarning(items, rowCount));
  if (rowCount && !sum) warnings.push(READING_MESSAGES.sumMismatch);
  return warnings;
};

/**
 * Lee la foto y arma la propuesta de compra.
 * @param {{ buffer: Buffer, supId?: number|null, useId: number }} input
 */
export const readInvoice = async ({ buffer, supId = null, useId }) => {
  assertPhoto(buffer);
  const remembered = lastColumns.get(useId);
  const previous = remembered && Date.now() - remembered.at < COLUMNS_TTL_MS ? remembered.columns : null;
  const parsed = await readInvoicePhoto(buffer, previous);
  if (parsed.found) lastColumns.set(useId, { columns: parsed.columns, at: Date.now() });

  const suppliers = await activeSuppliers();
  const chosen = supId ? suppliers.find((s) => s.supId === supId) : null;
  const supplierId = chosen?.supId ?? findSupplierId(parsed.lines, suppliers);
  const supplier = suppliers.find((s) => s.supId === supplierId) ?? null;
  const previousNumbers = supplier ? await previousInvoiceNumbers(supplier.supId) : [];

  const warnings = [];
  if (!parsed.found) warnings.push(READING_MESSAGES.noTable);
  if (!supplier) warnings.push(READING_MESSAGES.noSupplier);
  warnings.push(...totalsWarnings(parsed, parsed.rows.length));
  return buildProposal({
    supplier,
    rows: parsed.rows,
    invoiceNumber: findInvoiceNumber(parsed.lines, previousNumbers),
    printedDate: findPrintedDate(parsed.lines),
    warnings,
  });
};

/** El XML o el .zip llega como bytes; el tipo se reconoce por el contenido (invoiceXml). */
export const assertInvoiceFile = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw httpError(400, XML_MESSAGES.noFile);
  if (buffer.length > MAX_FILE_BYTES) throw httpError(400, XML_MESSAGES.tooLarge);
};

/** NIT del XML contra los proveedores activos, con o sin el dígito de verificación. */
export const supplierByNit = (suppliers, nit) =>
  nit ? (suppliers.find((s) => String(s.documentNumber ?? "").replace(/\D/g, "") === nit || `${s.documentNumber}${s.checkDigit ?? ""}`.replace(/\D/g, "") === nit) ?? null) : null;

/**
 * Lee el XML (o el .zip) de la factura electrónica y arma la misma propuesta que la foto
 * (DESGLOSE_LECTURA_XML).
 * @param {{ buffer: Buffer, supId?: number|null }} input
 */
export const readInvoiceFile = async ({ buffer, supId = null }) => {
  assertInvoiceFile(buffer);
  let parsed;
  try {
    parsed = readInvoiceXml(buffer);
  } catch (err) {
    if (err instanceof InvoiceFileError) throw httpError(400, err.message);
    throw err;
  }
  const suppliers = await activeSuppliers();
  const supplier = (supId ? suppliers.find((s) => s.supId === supId) : null) ?? supplierByNit(suppliers, parsed.supplier.nit);
  const warnings = [];
  if (!supplier) warnings.push(parsed.supplier.nit ? unknownSupplier(parsed.supplier.name, parsed.supplier.nit) : READING_MESSAGES.noSupplier);
  if (!parsed.rows.length) warnings.push(XML_MESSAGES.noLines);
  warnings.push(...totalsWarnings(parsed, parsed.rows.length));
  return buildProposal({ supplier, rows: parsed.rows, invoiceNumber: parsed.invoiceNumber, printedDate: parsed.printedDate, warnings });
};
