// Interpretación de los lotes del portafolio (docs/info/carga/lotes.csv, extraído de los Word por
// docs/info/carga/extraer_portafolio.py). Los Word escriben el vencimiento de muchas formas:
// "09.05.2030", "30.10.28", "2028.01.31", "15.SEPT.2027", "06.2028", "2027-OCT.31"...
// Lo que no se puede leer sin adivinar devuelve null y queda en el reporte para revisarlo a mano.

const MONTHS = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, SEPT: 9, OCT: 10, NOV: 11, DIC: 12 };

const pad = (n) => String(n).padStart(2, "0");
const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Fecha válida entre 2000 y 2099 → "AAAA-MM-DD"; si no, null. */
const isoDate = (year, month, day) => {
  if (!Number.isInteger(year) || year < 2000 || year > 2099) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > lastDay(year, month)) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
};

const yearOf = (token) => {
  if (/^\d{4}$/.test(token)) return Number(token);
  if (/^\d{2}$/.test(token)) return 2000 + Number(token);
  return null;
};

const monthOf = (token) => (/^\d{1,2}$/.test(token) ? Number(token) : (MONTHS[token] ?? null));

/**
 * Vencimiento escrito en el portafolio → "AAAA-MM-DD", o null si no se puede leer con certeza.
 * Con día: día-mes-año, o año-mes-día cuando empieza por un año de 4 cifras. Sin día (mes y año de
 * 4 cifras): el último día del mes, como se lee en los empaques "VENCE 06.2028".
 */
export const parseExpiry = (text) => {
  const tokens = String(text ?? "")
    .toUpperCase()
    .split(/[\s.\-/]+/)
    .filter(Boolean);
  if (tokens.length === 3) {
    const [a, b, c] = tokens;
    if (/^\d{4}$/.test(a)) return isoDate(Number(a), monthOf(b), /^\d{1,2}$/.test(c) ? Number(c) : NaN);
    if (!/^\d{1,2}$/.test(a)) return null;
    return isoDate(yearOf(c), monthOf(b), Number(a));
  }
  if (tokens.length === 2) {
    const [a, b] = tokens;
    // Mes y año (06.2028, JUN 2028) o año y mes (2028-06). El año siempre con 4 cifras: "02/27" es ambiguo.
    if (/^\d{4}$/.test(b) && monthOf(a)) return isoDate(Number(b), monthOf(a), lastDay(Number(b), monthOf(a)));
    if (/^\d{4}$/.test(a) && monthOf(b)) return isoDate(Number(a), monthOf(b), lastDay(Number(a), monthOf(b)));
  }
  return null;
};

/**
 * Número de lote del portafolio → texto del lote (mayúsculas, guion normal, sin el "VENCIMIENTO" que
 * a veces quedó pegado), o null si no parece un lote.
 */
export const cleanLot = (text) => {
  const text2 = String(text ?? "")
    .toUpperCase()
    .replaceAll(/[‒-―]/g, "-")
    .replace(/\.?VENCIMIENTO$/, "");
  // Sin regex con repetición al final (sonarjs/super-linear-regex): se recorta a mano.
  const edge = " .,;:-\t";
  let start = 0;
  let end = text2.length;
  while (start < end && edge.includes(text2[start])) start += 1;
  while (end > start && edge.includes(text2[end - 1])) end -= 1;
  const lot = text2.slice(start, end);
  if (lot.length < 2 || lot.length > 40 || !/\d/.test(lot)) return null;
  return lot;
};
