// Reconocer el producto de un renglón de la factura (DESGLOSE_LECTURA_FOTO, "Reconocer el producto"):
// claves de la memoria por proveedor, lotes sin separadores y parecido de nombres. Funciones puras.
// Todo va por el nombre: el código que imprime cada proveedor es suyo y puede cambiar (o el lector puede
// tomar por código el número del renglón), así que no se usa para reconocer (2026-12-11).
import { strip } from "./invoiceParse.js";

export const MARKS = Object.freeze({ RECOGNIZED: "RECOGNIZED", SUGGESTED: "SUGGESTED", NONE: "NONE" });

// Parecido mínimo para sugerir un producto por el nombre.
export const SUGGEST_SCORE = 0.5;

/** Mayúsculas, sin tildes, solo letras y números separados por un espacio. */
export const normalizeText = (text) =>
  strip(String(text ?? ""))
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** Clave de la memoria: `D:` + la descripción normalizada (hasta 150), o null si no hay descripción. */
export const aliasKey = (description) => {
  const d = normalizeText(description).slice(0, 150);
  return d ? `D:${d}` : null;
};

/** Lote para comparar: sin guiones, espacios, barras ni puntos, en mayúsculas. */
export const lotKey = (lot) => strip(String(lot ?? "")).replace(/[\s\-/.]/g, "");

// Palabras que no distinguen un producto de otro.
const STOP = new Set(["DE", "LA", "EL", "LOS", "LAS", "Y", "EN", "CON", "POR", "PARA", "SIN", "X", "UND", "UNIDAD", "UNIDADES", "CAJA", "CJ", "PAQUETE", "PAQ"]);

const trigrams = (text) => {
  const words = normalizeText(text)
    .split(" ")
    .filter((w) => w && !STOP.has(w));
  const set = new Set();
  for (const w of words) {
    const padded = ` ${w} `;
    for (let i = 0; i + 3 <= padded.length; i++) set.add(padded.slice(i, i + 3));
  }
  return set;
};

/**
 * Parecido entre la descripción de la factura y el nombre de un producto, de 0 a 1: la parte de los
 * trigramas de la descripción que también tiene el nombre (la factura suele abreviar; el catálogo, detallar).
 */
export const similarity = (description, name) => {
  const a = trigrams(description);
  const b = trigrams(name);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const g of a) if (b.has(g)) shared += 1;
  return shared / a.size;
};

/**
 * El producto más parecido a la descripción, solo por el nombre (no por el código), si llega al mínimo.
 * @param {string} description
 * @param {{ prdId: number, name: string }[]} products
 * @returns {{ prdId: number, score: number }|null}
 */
export const bestByName = (description, products) => {
  let best = null;
  for (const p of products) {
    const score = similarity(description, p.name);
    if (!best || score > best.score) best = { prdId: p.prdId, score };
  }
  return best && best.score >= SUGGEST_SCORE ? best : null;
};

// Parecido mínimo, en los dos sentidos, para proponer lo aprendido con una descripción casi igual (el lector
// de la foto puede cambiar una letra). Solo sugiere: "ESTERIL" y "NO ESTERIL" se parecen mucho.
export const LEARNED_SCORE = 0.8;

/**
 * Lo aprendido del proveedor con la descripción más parecida, si llega al mínimo en los dos sentidos.
 * @param {string} description
 * @param {{ spa_description: string }[]} learned
 */
export const closestLearned = (description, learned) => {
  let best = null;
  for (const alias of learned) {
    const score = Math.min(similarity(description, alias.spa_description), similarity(alias.spa_description, description));
    if (!best || score > best.score) best = { alias, score };
  }
  return best && best.score >= LEARNED_SCORE ? best : null;
};
