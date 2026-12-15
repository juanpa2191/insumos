// Factura electrónica DIAN (UBL 2.1) → los mismos renglones que arma la foto (DESGLOSE_LECTURA_XML).
// Acepta el `Invoice` o el `AttachedDocument` que lo envuelve, y el .zip que los trae. Los importes se
// leen como texto y se calculan con money.utils (DEC-024). No consulta la BD: el servicio reconoce el
// proveedor y los productos.
import { convertUnitCost, moneyText, percentText, sharePercent, sumMoney, toMoney } from "../../../../common/utils/money.utils.js";
import { formatInvoiceNumber } from "./invoiceHeader.js";
import { parseDate, strip } from "./invoiceParse.js";
import { all, find, first, readXml, textAt, XmlReadError } from "./xmlRead.js";
import { isZip, readZipXmlEntries, ZipReadError } from "./zipRead.js";

export const XML_MESSAGES = Object.freeze({
  noFile: "Elige el XML o el .zip de la factura.",
  tooLarge: "El archivo debe pesar máximo 5 MB.",
  invalidFile: "El archivo debe ser el XML o el .zip de la factura electrónica.",
  unreadable: "El XML de la factura no se pudo leer.",
  notInvoice: "El archivo no es una factura electrónica de venta.",
  zipNoInvoice: "El .zip no trae el XML de la factura.",
  zipBroken: "El .zip no se pudo abrir.",
  noLines: "La factura no trae productos.",
});

export const fractionalQuantity = (quantity) => `La cantidad de la factura es ${quantity}: no es entera, revísala.`;

export class InvoiceFileError extends Error {}

const IVA_SCHEME = "01";
const NUMERIC = /^\d+(\.\d+)?$/;
const ZERO = /^0*(\.0*)?$/;
// Tolerancia del control del renglón: un peso, por los redondeos del emisor.
const LINE_TOLERANCE = 1;

const numberText = (text) => (text && NUMERIC.test(text.trim()) ? text.trim() : null);

/** Cantidad entera de la factura ("3", "3.00") o null; el texto original, para el aviso. */
const readQuantity = (text) => {
  const value = numberText(text);
  if (!value) return { qty: null, fractional: null };
  if (!/^\d+(\.0+)?$/.test(value)) return { qty: null, fractional: value };
  const qty = Number.parseInt(value, 10);
  return qty > 0 ? { qty, fractional: null } : { qty: null, fractional: null };
};

/** Tarifa del IVA (impuesto 01) del renglón; "0" si no lo trae. */
const vatRateOf = (line) => {
  for (const total of all(line, "TaxTotal")) {
    for (const sub of all(total, "TaxSubtotal")) {
      const category = first(sub, "TaxCategory");
      if (textAt(category, "TaxScheme", "ID") !== IVA_SCHEME) continue;
      return numberText(textAt(category, "Percent") ?? textAt(sub, "Percent")) ?? "0";
    }
  }
  return "0";
};

/** Descuentos del renglón: `AllowanceCharge` con `ChargeIndicator=false`. */
const allowancesOf = (line) =>
  all(line, "AllowanceCharge")
    .filter((a) => textAt(a, "ChargeIndicator")?.toLowerCase() === "false")
    .map((a) => ({ percent: numberText(textAt(a, "MultiplierFactorNumeric")), amount: numberText(textAt(a, "Amount")) ?? "0", base: numberText(textAt(a, "BaseAmount")) }));

/** % de descuento: el declarado si hay uno solo; si no, lo descontado sobre la base (o el bruto). */
const discountPercentOf = (allowances, gross) => {
  if (!allowances.length) return "0";
  if (allowances.length === 1 && allowances[0].percent) return percentText(allowances[0].percent);
  const base = allowances[0].base ?? gross;
  return sharePercent(sumMoney(allowances.map((a) => a.amount)), base)?.toFixed(2) ?? "0";
};

const LOT_IN_TEXT = /\bLOTE?\b\s*(?:N[O°º.]*)?\s*[:#.]?\s*([A-Z0-9][A-Z0-9\-/.]{1,29})/;
const EXPIRY_IN_TEXT = /\b(?:VENCE|VENC\w*|VTO|F\.?\s*V\.?)\s*[:.]?\s*(\S+(?:\s\S+)?)/;

/** Lote y vencimiento: `ItemInstance`, luego `AdditionalItemProperty`, luego la descripción. */
const lotOf = (item, description) => {
  const instance = first(item, "ItemInstance", "LotIdentification");
  let lot = textAt(instance, "LotNumberID");
  let exp = textAt(instance, "ExpiryDate");
  for (const property of all(item, "AdditionalItemProperty")) {
    const name = strip(textAt(property, "Name") ?? "");
    const value = textAt(property, "Value");
    if (!value) continue;
    if (!lot && /\bLOTE?\b/.test(name)) lot = value;
    if (!exp && /VENC|VTO|EXPIR/.test(name)) exp = value;
  }
  const text = strip(description);
  lot ??= LOT_IN_TEXT.exec(text)?.[1] ?? null;
  exp ??= EXPIRY_IN_TEXT.exec(text)?.[1] ?? null;
  return { lot: lot ? lot.trim().toUpperCase().slice(0, 40) : "", exp: exp ? parseDate(exp) : null };
};

/** Control: cantidad × valor − descuentos contra el valor del renglón ("sin comprobar" si falta un dato). */
const lineFlag = (gross, allowances, total) => {
  if (!gross || !total) return "sin comprobar";
  const off = gross.minus(sumMoney(allowances.map((a) => a.amount))).minus(toMoney(total)).abs();
  return off.greaterThan(LINE_TOLERANCE) ? "alerta" : null;
};

/** Un `InvoiceLine` → renglón con la forma de la foto. */
const readLine = (line) => {
  const item = first(line, "Item");
  const description = (all(item, "Description").map((d) => d.text.trim()).filter(Boolean).join(" ") || "").replace(/\s+/g, " ");
  const sellerCode = textAt(item, "SellersItemIdentification", "ID");
  const standardCode = textAt(item, "StandardItemIdentification", "ID");
  const quantityText = textAt(line, "InvoicedQuantity");
  const { qty, fractional } = readQuantity(quantityText);
  const price = numberText(textAt(line, "Price", "PriceAmount"));
  const baseQuantity = numberText(textAt(line, "Price", "BaseQuantity"));
  const perUnits = baseQuantity && !ZERO.test(baseQuantity) ? baseQuantity : "1";
  const unit = price ? convertUnitCost(price, 1, perUnits).toFixed(2) : null;
  const total = moneyText(numberText(textAt(line, "LineExtensionAmount")));
  const allowances = allowancesOf(line);
  const gross = unit && qty ? toMoney(unit).times(String(qty)) : null;
  const disc = gross ? discountPercentOf(allowances, gross) : "0";
  const flag = lineFlag(gross, allowances, total);
  const { lot, exp } = lotOf(item, description);
  const code = (sellerCode ?? standardCode ?? "").slice(0, 60);
  return {
    qty,
    unit,
    total,
    disc,
    iva: vatRateOf(line),
    lot,
    exp,
    desc: description,
    code,
    barcode: standardCode,
    flag,
    text: [code, description].filter(Boolean).join(" · ") || quantityText || "",
    extraWarnings: fractional ? [fractionalQuantity(fractional)] : [],
  };
};

/** Número con su prefijo DIAN: ID "FE12345" + prefijo "FE" → "FE-12345". */
const invoiceNumberOf = (invoice) => {
  const id = (textAt(invoice, "ID") ?? "").toUpperCase().replace(/\s+/g, "");
  if (!id) return null;
  const prefix = (find(invoice, "Prefix")?.text ?? "").trim().toUpperCase();
  const numbered = prefix && id.startsWith(prefix) && id.length > prefix.length ? `${prefix}-${id.slice(prefix.length).replace(/^-/, "")}` : id;
  const formatted = formatInvoiceNumber(numbered.replace("-", " ")) ?? numbered;
  return /^[A-Z0-9][A-Z0-9\-/.]{0,39}$/.test(formatted) ? formatted : null;
};

const supplierOf = (invoice) => {
  const party = first(invoice, "AccountingSupplierParty", "Party");
  const tax = first(party, "PartyTaxScheme");
  const nit = (textAt(tax, "CompanyID") ?? textAt(first(party, "PartyLegalEntity"), "CompanyID") ?? "").replace(/\D/g, "");
  const name = textAt(tax, "RegistrationName") ?? textAt(first(party, "PartyLegalEntity"), "RegistrationName") ?? textAt(party, "PartyName", "Name");
  return { nit: nit || null, name: name ?? null };
};

/** NIT del comprador, solo dígitos (puede traer el dígito de verificación). */
const buyerNitOf = (invoice) => {
  const party = first(invoice, "AccountingCustomerParty", "Party");
  const id = textAt(first(party, "PartyTaxScheme"), "CompanyID") ?? textAt(first(party, "PartyLegalEntity"), "CompanyID") ?? textAt(first(party, "PartyIdentification"), "ID");
  return (id ?? "").replace(/\D/g, "") || null;
};

/** CUFE (cbc:UUID de la factura): hexadecimal de hasta 96 caracteres, en minúsculas; null si falta o no es válido. */
const cufeOf = (invoice) => {
  const value = (textAt(invoice, "UUID") ?? "").trim().toLowerCase();
  return /^[0-9a-f]{40,96}$/.test(value) ? value : null;
};

/** De un documento: { invoice, xml } de la factura (directa o dentro del AttachedDocument), o null si no es factura. */
const invoiceIn = (root, xml) => {
  if (root.name === "Invoice") return { invoice: root, xml };
  if (root.name !== "AttachedDocument") return null;
  const inner = textAt(root, "Attachment", "ExternalReference", "Description");
  if (!inner) return null;
  const nested = readXml(inner);
  return nested.name === "Invoice" ? { invoice: nested, xml: inner } : null;
};

const parseDocument = (text) => {
  try {
    return invoiceIn(readXml(text), text);
  } catch (err) {
    if (err instanceof XmlReadError) throw new InvoiceFileError(XML_MESSAGES.unreadable);
    throw err;
  }
};

/**
 * El archivo (XML o .zip) → sus facturas UBL ({ invoice, xml }), o InvoiceFileError con el mensaje para el
 * usuario. Con `onlyFirst`, para en la primera.
 */
const invoicesFromFile = (buffer, { onlyFirst }) => {
  if (isZip(buffer)) {
    let entries;
    try {
      entries = readZipXmlEntries(buffer);
    } catch (err) {
      if (err instanceof ZipReadError) throw new InvoiceFileError(XML_MESSAGES.zipBroken);
      throw err;
    }
    const found = [];
    for (const entry of entries) {
      try {
        const invoice = parseDocument(entry.text);
        if (invoice) found.push(invoice);
        if (invoice && onlyFirst) break;
      } catch (err) {
        if (!(err instanceof InvoiceFileError)) throw err;
      }
    }
    if (!found.length) throw new InvoiceFileError(XML_MESSAGES.zipNoInvoice);
    return found;
  }
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  if (!text.trimStart().startsWith("<")) throw new InvoiceFileError(XML_MESSAGES.invalidFile);
  const invoice = parseDocument(text);
  if (!invoice) throw new InvoiceFileError(XML_MESSAGES.notInvoice);
  return [invoice];
};

/** Una factura UBL → encabezado, renglones y control de la suma. */
const readInvoice = (invoice) => {
  const rows = all(invoice, "InvoiceLine").map(readLine);
  const printed = moneyText(numberText(textAt(invoice, "LegalMonetaryTotal", "LineExtensionAmount")));
  const read = rows.every((r) => r.total) ? sumMoney(rows.map((r) => r.total)) : null;
  return {
    supplier: supplierOf(invoice),
    invoiceNumber: invoiceNumberOf(invoice),
    printedDate: parseDate(textAt(invoice, "IssueDate") ?? ""),
    rows,
    items: rows.length,
    sum: printed !== null && read !== null && read.minus(toMoney(printed)).abs().lessThanOrEqualTo(LINE_TOLERANCE),
  };
};

/**
 * Lee el XML o el .zip de la factura electrónica.
 * @param {Buffer} buffer
 * @returns {{ supplier: {nit: string|null, name: string|null}, invoiceNumber: string|null, printedDate: string|null, rows: object[], items: number, sum: boolean }}
 */
export const readInvoiceXml = (buffer) => readInvoice(invoicesFromFile(buffer, { onlyFirst: true })[0].invoice);

/**
 * Todas las facturas del archivo, para la bandeja del correo (SPEC_FACTURAS_CORREO): además de lo que da
 * readInvoiceXml, el CUFE, el NIT del comprador, el total a pagar y el XML de la factura para guardarlo.
 */
export const readReceivedInvoices = (buffer) =>
  invoicesFromFile(buffer, { onlyFirst: false }).map(({ invoice, xml }) => ({
    ...readInvoice(invoice),
    cufe: cufeOf(invoice),
    buyerNit: buyerNitOf(invoice),
    payableTotal: moneyText(numberText(textAt(invoice, "LegalMonetaryTotal", "PayableAmount"))),
    invoiceXml: xml,
  }));
