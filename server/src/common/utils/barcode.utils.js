// Lectura de códigos de barras (docs/specs/SPEC_COMPRAS.md, "Lectura del código"). Funciones puras:
// reciben el texto que entregó la pistola o la cámara y devuelven el código normalizado, más el lote,
// el vencimiento y el serial cuando el código es GS1 (DataMatrix o GS1-128 de los medicamentos).
//
// - Un GTIN (EAN-8, UPC-A, EAN-13, GTIN-14) se normaliza a GTIN-14: el EAN-13 de la caja y el GTIN
//   del DataMatrix encuentran el mismo producto (INV-I7).
// - GS1 con el separador GS (\x1D, FNC1) o en forma legible con paréntesis "(01)…(17)…(10)…".
//   Sin separador, un dato variable (lote, serial) llega hasta el final: se lee bien si es el último.

const GS = "\u001D";
const GTIN_LENGTHS = new Set([8, 12, 13, 14]);
const DIGITS = /^\d+$/;

// Identificadores de aplicación de largo fijo (sin separador después). Los demás son variables.
const FIXED_LENGTH = Object.freeze({ "00": 18, "01": 14, "02": 14, 11: 6, 12: 6, 13: 6, 15: 6, 16: 6, 17: 6, 20: 2 });
// Variables conocidos de dos dígitos; otros de 3-4 dígitos no se interpretan y cortan la lectura.
const VARIABLE_TWO_DIGITS = new Set(["10", "21", "22", "30", "37", "90", "91", "92", "93", "94", "95", "96", "97", "98", "99"]);
const MAX_VARIABLE = 20;

/** ¿El dígito de control (módulo 10 de GS1) de un GTIN de 8, 12, 13 o 14 dígitos es correcto? */
export const isValidGtin = (value) => {
  const text = String(value ?? "");
  if (!DIGITS.test(text) || !GTIN_LENGTHS.has(text.length)) return false;
  const digits = text.padStart(14, "0").split("").map((d) => d.charCodeAt(0) - 48);
  const check = digits.pop();
  // Desde la derecha (junto al dígito de control) los pesos son 3, 1, 3, 1…
  const sum = digits.reverse().reduce((acc, digit, index) => acc + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
};

/** GTIN-14 con ceros a la izquierda, o null si el texto no es un GTIN por largo y dígitos. */
export const normalizeGtin = (value) => {
  const text = String(value ?? "");
  return DIGITS.test(text) && GTIN_LENGTHS.has(text.length) ? text.padStart(14, "0") : null;
};

/** Fecha AAMMDD de GS1 → "AAAA-MM-DD"; el día 00 es el último del mes. null si no es válida. */
export const gs1Date = (yymmdd) => {
  if (!/^\d{6}$/.test(yymmdd ?? "")) return null;
  const year = 2000 + Number.parseInt(yymmdd.slice(0, 2), 10);
  const month = Number.parseInt(yymmdd.slice(2, 4), 10);
  let day = Number.parseInt(yymmdd.slice(4, 6), 10);
  if (month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day === 0) day = lastDay;
  if (day > lastDay) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

/** Elementos de la forma legible "(01)07701234567890(17)251231(10)L123". */
const parseParenthesized = (text) => {
  const elements = {};
  for (const match of text.matchAll(/\((\d{2,4})\)([^(]*)/g)) elements[match[1]] = match[2].trim();
  return elements;
};

/** Elementos de la forma cruda: AI + dato, con GS después de cada dato variable que no sea el último. */
const parseRaw = (text) => {
  const elements = {};
  let rest = text;
  while (rest.length >= 2) {
    if (rest.startsWith(GS)) {
      rest = rest.slice(1);
      continue;
    }
    const ai = rest.slice(0, 2);
    if (FIXED_LENGTH[ai]) {
      elements[ai] = rest.slice(2, 2 + FIXED_LENGTH[ai]);
      rest = rest.slice(2 + FIXED_LENGTH[ai]);
    } else if (VARIABLE_TWO_DIGITS.has(ai)) {
      const end = rest.indexOf(GS, 2);
      const value = end === -1 ? rest.slice(2) : rest.slice(2, end);
      elements[ai] = value.slice(0, MAX_VARIABLE);
      rest = end === -1 ? "" : rest.slice(end + 1);
    } else {
      break;
    }
  }
  return elements;
};

/** ¿Parece GS1 crudo? Empieza con (01) + 14 dígitos y no es solo un número largo de otro tipo. */
const looksLikeRawGs1 = (text) => /^01\d{14}/.test(text) && (text.length === 16 || text.includes(GS) || /^01\d{14}(1[0-7]|21)/.test(text));

/** Quita el identificador de simbología AIM que algunas pistolas anteponen ("]d2", "]C1", "]Q3"). */
const stripSymbologyId = (text) => text.replace(/^\][A-Za-z]\d/, "");

const clean = (value) => (value ? value.toUpperCase() : null);

/**
 * Interpreta lo leído.
 * @returns {{ code: string, isGtin: boolean, lotNumber: string|null, expiryDate: string|null, serial: string|null }}
 *          `code` vacío si no hay nada que buscar.
 */
export const parseBarcode = (raw) => {
  const text = stripSymbologyId(String(raw ?? "").replace(/[\r\n]/g, "").trim());
  const empty = { code: "", isGtin: false, lotNumber: null, expiryDate: null, serial: null };
  if (!text) return empty;

  const isParenthesized = text.startsWith("(");
  if (isParenthesized || looksLikeRawGs1(text)) {
    const elements = isParenthesized ? parseParenthesized(text) : parseRaw(text);
    const gtin = normalizeGtin(elements["01"]);
    if (gtin) {
      return { code: gtin, isGtin: true, lotNumber: clean(elements["10"]), expiryDate: gs1Date(elements["17"]), serial: clean(elements["21"]) };
    }
  }

  const gtin = normalizeGtin(text);
  if (gtin) return { ...empty, code: gtin, isGtin: true };
  return { ...empty, code: text.replaceAll(GS, "").toUpperCase() };
};
