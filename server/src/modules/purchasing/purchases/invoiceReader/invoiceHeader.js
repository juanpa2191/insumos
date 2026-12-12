// Encabezado de la factura leído de la foto (DESGLOSE_LECTURA_FOTO, tarea 4): proveedor por su NIT,
// número de factura y fecha impresa. Son propuestas que el usuario revisa. La fecha impresa es solo una
// referencia: la compra guarda la fecha de pago, que escribe el usuario (SPEC_LECTURA_FACTURAS).
// Funciones puras sobre las líneas de texto.
import { parseDate, strip } from "./invoiceParse.js";

const digitsOnly = (text) => String(text ?? "").replace(/\D/g, "");

/**
 * Proveedor cuyo número de documento aparece en el texto (con o sin puntos, guion y dígito de
 * verificación). Si aparecen varios, el que sale más arriba: el emisor va en el encabezado.
 * @param {string[]} lines
 * @param {{ supId: number, documentNumber: string, checkDigit?: string|null }[]} suppliers
 * @returns {number|null} sup_id
 */
export const findSupplierId = (lines, suppliers) => {
  const known = suppliers.map((s) => ({ ...s, digits: digitsOnly(s.documentNumber) })).filter((s) => s.digits.length >= 6);
  for (const line of lines) {
    const numbers = line.replace(/(\d)[.\s,](?=\d)/g, "$1").match(/\d[\d-]{5,16}/g) ?? [];
    for (const raw of numbers) {
      const [main, dv] = raw.split("-");
      const found = known.find(
        (s) => main === s.digits || (dv !== undefined && main === s.digits && dv === s.checkDigit) || (main.length === s.digits.length + 1 && main.startsWith(s.digits) && (!s.checkDigit || main.endsWith(s.checkDigit)))
      );
      if (found) return found.supId;
    }
  }
  return null;
};

// Desde aquí, el resto de la línea trae números que no son el de la factura (resolución, rangos, cuentas,
// direcciones, NIT, pedidos…): se corta la línea en la primera de estas palabras.
const NOT_INVOICE = /RESOLUC|AUTORIZ|RANGO|HABILITA|DESDE|HASTA|VIGENCIA|CUENTA|AHORRO|CORRIENTE|BANCO|BANCOLOMBIA|DAVIVIENDA|BBVA|PEDIDO|ITEMS|TEL|PBX|CALLE|CARRERA|\bCRA?\b|\bDG\b|DIRECCION|NIT|REMISION|ORDEN|CUFE|CUDE|CONVENIO|PAGINA|CLIENTE|CODIGO|\bRES\b/;

/** "FIE 35068", "FERI1902835" o "MCGA-225042" → "FIE-35068", "FERI-1902835", "MCGA-225042". */
export const formatInvoiceNumber = (text) => {
  const s = strip(String(text ?? "")).replace(/\s+/g, " ").trim();
  const m = /^([A-Z]{1,6})[\s.-]*(\d{2,12})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}`;
  return /^\d{2,12}$/.test(s) ? s : null;
};

const prefixOf = (number) => /^([A-Z]+)-/.exec(number ?? "")?.[1] ?? null;

/** Cada línea en mayúsculas sin tildes, cortada donde empiezan los números que no son de la factura. */
const usableSegments = (lines) =>
  lines.map((raw) => {
    const line = strip(raw);
    const cut = NOT_INVOICE.exec(line);
    return cut ? line.slice(0, cut.index) : line;
  });

const digitsOf = (number) => (number ?? "").replace(/\D/g, "");

/**
 * El prefijo que el proveedor ya usó, seguido de cifras: "FEVM No. 746090" → "FEVM-746090". Se descarta
 * el final de un rango de numeración ("… AL FRE 83000", "FRE 83000 FECHA VIGENCIA"). Entre varios, el más
 * cercano a su última factura: la numeración crece.
 */
const withKnownPrefix = (segments, prefixes, previousNumbers) => {
  for (const prefix of prefixes) {
    const re = new RegExp(`\\b${prefix}\\s*(?:N[O°º]?\\.?\\s*)?[:.#-]?\\s*(\\d{3,12})\\b(?!\\s*(?:AL\\b|HASTA\\b|FECHA\\s*$))`, "g");
    const found = segments.flatMap((segment) => [...segment.matchAll(re)].map((m) => m[1]));
    if (!found.length) continue;
    const last = previousNumbers.find((n) => prefixOf(n) === prefix);
    const reference = Number(digitsOf(last)) || 0;
    const closest = [...found].sort((a, b) => Math.abs(Number(a) - reference) - Math.abs(Number(b) - reference))[0];
    return `${prefix}-${closest}`;
  }
  return null;
};

/**
 * Número de factura (propuesta que el usuario revisa). Si el proveedor ya tiene facturas con prefijo, se
 * busca ese prefijo seguido de cifras. Si no, lo que sigue a "No.", "N°" o "Factura", prefiriendo el que
 * tiene prefijo de letras.
 * @param {string[]} lines
 * @param {string[]} [previousNumbers]  Números de facturas anteriores del proveedor, del más reciente.
 */
export const findInvoiceNumber = (lines, previousNumbers = []) => {
  const segments = usableSegments(lines);
  const prefixes = [...new Set(previousNumbers.map(prefixOf).filter(Boolean))];
  const known = withKnownPrefix(segments, prefixes, previousNumbers);
  if (known) return known;
  const candidates = [];
  const re = /(?:\bN(?:O|RO)?\b\.?|N[°º]|\bFACT(?:URA)?\b\.?)\s*[:.#]?\s*([A-Z]{1,6}[\s.-]?\d{2,12}|\d{3,12})\b/g;
  for (const segment of segments) {
    for (const m of segment.matchAll(re)) {
      const number = formatInvoiceNumber(m[1]);
      if (number) candidates.push(number);
    }
  }
  const onlyDigits = previousNumbers.length > 0 && prefixes.length === 0;
  return (onlyDigits ? candidates.find((c) => !prefixOf(c)) : candidates.find((c) => prefixOf(c))) ?? candidates[0] ?? null;
};

/** Fecha impresa de la factura (expedición o fecha de factura), solo como referencia. */
export const findPrintedDate = (lines) => {
  for (const raw of lines) {
    const line = strip(raw);
    const m = /FECHA(?: DE)?(?: FACTURA| EXPEDICION| EMISION| Y HORA(?: DE CREACION)?)?\s*[:.]?\s*(.{6,24})/.exec(line);
    if (!m || /VENC|VIGENCIA|RESOLUC|ENTREGA/.test(line.slice(Math.max(0, m.index - 12), m.index + 30))) continue;
    const date = parseDate(m[1]);
    if (date) return date;
  }
  return null;
};
