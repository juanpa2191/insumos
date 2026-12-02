// Total en letras para la cuenta de cobro (docs/info/ANALISIS_CUENTA_COBRO.md, "Letras"):
// "434100.00" → "CUATROCIENTOS TREINTA Y CUATRO MIL CIEN PESOS M/CTE". Recibe el texto del importe
// (DEC-024): los centavos, si los hay, se escriben "CON 50/100". Hasta 999.999.999.999.

const UNITS = ["", "UN", "DOS", "TRES", "CUATRO", "CINCO", "SEIS", "SIETE", "OCHO", "NUEVE"];
const TEENS = ["DIEZ", "ONCE", "DOCE", "TRECE", "CATORCE", "QUINCE", "DIECISÉIS", "DIECISIETE", "DIECIOCHO", "DIECINUEVE"];
const TWENTIES = ["VEINTE", "VEINTIUN", "VEINTIDÓS", "VEINTITRÉS", "VEINTICUATRO", "VEINTICINCO", "VEINTISÉIS", "VEINTISIETE", "VEINTIOCHO", "VEINTINUEVE"];
const TENS = ["", "", "", "TREINTA", "CUARENTA", "CINCUENTA", "SESENTA", "SETENTA", "OCHENTA", "NOVENTA"];
const HUNDREDS = ["", "CIENTO", "DOSCIENTOS", "TRESCIENTOS", "CUATROCIENTOS", "QUINIENTOS", "SEISCIENTOS", "SETECIENTOS", "OCHOCIENTOS", "NOVECIENTOS"];

export const MAX_WORDS_AMOUNT = 999_999_999_999;

const tensWords = (n) => {
  if (n < 10) return UNITS[n];
  if (n < 20) return TEENS[n - 10];
  if (n < 30) return TWENTIES[n - 20];
  const unit = n % 10;
  return unit ? `${TENS[Math.floor(n / 10)]} Y ${UNITS[unit]}` : TENS[Math.floor(n / 10)];
};

/** 0-999, con "UN" apocopado (se corrige al final si es el último número). */
const hundredsWords = (n) => {
  if (n === 100) return "CIEN";
  const rest = tensWords(n % 100);
  const hundred = HUNDREDS[Math.floor(n / 100)];
  return [hundred, rest].filter(Boolean).join(" ");
};

/** 0-999.999 */
const thousandsWords = (n) => {
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  let head = "";
  if (thousands === 1) head = "MIL";
  else if (thousands > 1) head = `${hundredsWords(thousands)} MIL`;
  return [head, hundredsWords(rest)].filter(Boolean).join(" ");
};

/** Entero en letras (0 → "CERO"), con "UN" como se usa delante de "PESOS" o "MILLONES". */
export const integerWords = (n) => {
  if (!Number.isInteger(n) || n < 0 || n > MAX_WORDS_AMOUNT) throw new RangeError(`Fuera de rango: ${n}`);
  if (n === 0) return "CERO";
  const millions = Math.floor(n / 1_000_000);
  const rest = n % 1_000_000;
  let head = "";
  if (millions === 1) head = "UN MILLÓN";
  else if (millions > 1) head = `${thousandsWords(millions)} MILLONES`;
  return [head, thousandsWords(rest)].filter(Boolean).join(" ");
};

/**
 * Importe en pesos en letras. "1000000.00" → "UN MILLÓN DE PESOS M/CTE" (con "DE" cuando termina en
 * millón o millones exactos).
 */
export const amountInWords = (amountText) => {
  const text = String(amountText ?? "").trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) throw new RangeError(`Importe inválido: ${amountText}`);
  const [integerText, decimals = ""] = text.split(".");
  const integer = Number.parseInt(integerText, 10);
  const cents = Number.parseInt(decimals.padEnd(2, "0") || "0", 10);
  const words = integerWords(integer);
  const exactMillions = integer >= 1_000_000 && integer % 1_000_000 === 0;
  const currency = `${exactMillions ? "DE " : ""}${integer === 1 ? "PESO" : "PESOS"}`;
  const centsText = cents ? ` CON ${String(cents).padStart(2, "0")}/100` : "";
  return `${words} ${currency}${centsText} M/CTE`;
};
