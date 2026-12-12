// Renglones de la factura a partir del texto leído en la foto (DESGLOSE_LECTURA_FOTO, tarea 3; reglas
// medidas en la etapa 0 con 27 fotos de 18 proveedores, SPEC_LECTURA_FACTURAS). Reconoce la fila de
// títulos de la tabla, asigna cada palabra a su columna, arma los renglones (uno o varios lotes por
// producto), y hace las cuentas de control: cantidad × valor contra el total del renglón, y la suma
// contra los totales del pie. Funciones puras, sin BD ni foto.
//
// Los números son los que trae la foto, para reconocer columnas y comprobar cuentas: no son importes
// del sistema. El servidor recalcula todo con money.utils al guardar (DEC-024).
import { group, prepare } from "./invoiceLines.js";

/** Mayúsculas sin tildes. */
export const strip = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();

// Nombres de columna: se buscan dentro de cada texto de la fila de títulos, aunque el lector haya pegado dos.
const COLUMNS = [
  ["total", /V(?:R|ALOR|LR)?\.? ?(?:SUB ?)?TOTA?L?(?: NETO)?(?![A-Z])|SUB ?TOTAL|\bTOTA?L?(?: NETO)?\b/],
  ["list", /V[LE]R\.? ?LISTA/],
  ["unit", /(?:VALOR|VR|VAL|V|VLR|VIR|PRECIO)\.? ?(?:UNITARIO|UNIDAD|UNIT|UND|UNI|UN)\b\.?|PRECIO\b|V\.? ?[A-Z]?N[A-Z]{1,3}ARI[OU]|UN[A-Z]{1,3}ARI[OU]/],
  ["taxv", /VALOR IVA|IMPUESTO VALOR/],
  ["iva", /(?:% ?|O\/O)?[IL1]VA ?%?|IMPTO\.? ?CARGO|^IMPTO\.?$/],
  ["disc", /%? ?(?:DCTO|DESC|DCT|DTOS?|DES|DTO)\b\.? ?%?|DESCUENTO/],
  ["lot", /LOTE(?:\/SERIAL)?/],
  ["exp", /F\.? ?V(?:ENCE|CTO|CMTO)?\b\.?|VENCIMIENTO|VENCE|FECHA DE|VTO/],
  ["qty", /CANTIDAD|CANTI|CANT\b\.?/],
  ["desc", /DESCRIPCION|NOMBRE PRODUCTO|NOMBRE|PRODUCTO/],
  ["code", /CODIGO|COD\.?(?: ?REF\.?)?|REFERENCIA/],
  ["inv", /(?:REG|R)\.? ?INVIMA|INVIMA/],
  ["cum", /(?:CODIGO )?CUM\b/],
  ["atc", /(?:CODIGO )?ATC\b/],
  ["x", /LABORATORIO|MARCA|U\.? ?MED(?:IDA)?|\bUNIDAD\b|\bUND\b|\bOP\b|VENDEDOR|P CERO|%[123]|IUM|\bITEM\b|EMBALAJE/],
];

/** Columnas que nombra un texto de la fila de títulos, con su posición horizontal. */
const headersOf = (piece) => {
  let s = strip(piece.ch.map((c) => c[0]).join(""));
  const found = [];
  for (const [k, re] of COLUMNS) {
    const g = new RegExp(re.source, "g");
    let m;
    while ((m = g.exec(s)) && m[0]) {
      const a = piece.ch[m.index];
      const b = piece.ch[m.index + m[0].length - 1];
      if (a && b) found.push({ k, x0: a[1], x1: b[1], text: m[0] });
      s = s.slice(0, m.index) + "\u0001".repeat(m[0].length) + s.slice(m.index + m[0].length);
      g.lastIndex = 0;
    }
  }
  return found;
};

const MONTHS = ["ENE|JAN", "FEB", "MAR", "ABR|APR", "MAY", "JUN", "JUL", "AGO|AUG", "SEP", "OCT", "NOV", "DIC|DEC"];

/** AAAA-MM-DD; sin día, el último del mes (como en GS1). Fuera de 2020–2045, null. */
const iso = (year, month, day) => {
  const y = Number(year);
  const m = Number(month);
  if (y < 2020 || y > 2045 || m < 1 || m > 12) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const d = day ? Number(day) : last;
  return d < 1 || d > last ? null : `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

/** Fecha en los formatos vistos en las facturas: 2027-05-31, 31/05/2027, 20270531, 31 MAY 2027, MAY 2027, 05/2027. */
export const parseDate = (text) => {
  const s = strip(text);
  let m;
  if ((m = /(20\d\d)[-/.](\d\d)[-/.](\d\d)/.exec(s))) return iso(m[1], m[2], m[3]);
  if ((m = /(\d{1,2})[-/.](\d\d)[-/.](20\d\d)/.exec(s))) return iso(m[3], m[2], m[1]);
  if ((m = /\b(20[2-4]\d)([01]\d)([0-3]\d)\b/.exec(s))) return iso(m[1], m[2], m[3]);
  for (let i = 0; i < 12; i++) {
    if ((m = new RegExp(`(\\d{1,2}) ?\\.?(?:${MONTHS[i]})[A-Z]*[. ]*(20\\d\\d)`).exec(s))) return iso(m[2], i + 1, m[1]);
    if ((m = new RegExp(`(?:${MONTHS[i]})[A-Z]* ?(\\d{1,2}) ?(20\\d\\d)`).exec(s))) return iso(m[2], i + 1, m[1]);
    if ((m = new RegExp(`(?:${MONTHS[i]})[A-Z]*[\\/ .]*(20\\d\\d)`).exec(s))) return iso(m[1], i + 1);
  }
  if ((m = /\b(\d\d)\/(20\d\d)/.exec(s))) return iso(m[2], m[1]);
  return null;
};

/**
 * Número leído: corrige O→0 e I/l/|→1; un grupo final de 3 cifras es de miles ("1.234" = 1234,
 * "1.234,50" = 1234.5). null si no es un número.
 */
export const readNumber = (text) => {
  const s = text
    .replace(/[|\]]+\s*$/, "")
    .replace(/[oO]/g, "0")
    .replace(/[lI|]/g, "1")
    .replace(/\s/g, "")
    .replace(/^[^0-9]+|[^0-9]+$/g, "");
  if (!/^\d[\d.,:;]*$/.test(s)) return null;
  const parts = s.split(/[.,:;]+/);
  if (parts.length === 1) return Number(parts[0]);
  const last = parts[parts.length - 1];
  return last.length === 3 && parts.slice(1).every((x) => x.length === 3) ? Number(parts.join("")) : Number(parts.slice(0, -1).join("") + "." + last);
};

/** Lecturas posibles de un importe: tal cual y, si el $ se leyó como 5, 8 o S, sin el primer carácter. */
const candidates = (text) => {
  const found = [];
  const a = readNumber(text);
  if (a !== null) found.push(a);
  const t = text.trim();
  if (/^[58]\d{1,3}[.,:]/.test(t) && t.length > 5) {
    const b = readNumber(t.slice(1));
    if (b) found.push(b);
  }
  return found;
};

const near = (a, b) => Math.abs(a - b) <= Math.max(1.01, Math.abs(b) * 2e-5);

// Primer texto de una línea que ya es el pie de la factura.
const END =
  /^(SUB ?TOTAL|SON\b|PRODUCTOS RESALTADOS|VALOR(ES)? EN LETRA|TOTAL (ITEMS|LINEAS|N|BRUTO)|EXENTO|NOTAS|OBSERVACION|NO ARTICULOS|MONEDA|CANTIDAD DE|POLITICA|MERCANCIA|RESPONSABLES DE|NO SE ACEPTAN|CUFE)/;

const isIntegerish = (q) => Math.abs(q - Math.round(q)) < 5e-4 * Math.max(1, q / 50);

/** La fila de títulos de la tabla: la que más columnas reconoce (con peso extra para descripción, cantidad y valor). */
const findHeader = (lines) => {
  let best = null;
  for (const line of lines) {
    const h = line.t.flatMap(headersOf);
    const keys = new Set(h.map((x) => x.k));
    const score = keys.size + (keys.has("desc") ? 2 : 0) + (keys.has("qty") ? 2 : 0) + (keys.has("unit") ? 2 : 0);
    if ((keys.has("qty") || keys.has("unit")) && (!best || score > best.s)) best = { s: score, l: line, h };
  }
  return best;
};

/** Completa los títulos con los de las líneas vecinas (títulos en dos renglones) y resuelve repetidos. */
const settleColumns = (best, lines) => {
  const hy = best.l.y;
  const hh = best.l.h;
  let H = best.h;
  for (const line of lines) {
    if (line === best.l || Math.abs(line.y - hy) >= hh * 1.7) continue;
    for (const h of line.t.flatMap(headersOf)) {
      const overlaps = H.some((q) => Math.min(q.x1, h.x1) - Math.max(q.x0, h.x0) > 0);
      if (h.k !== "x" && !H.some((q) => q.k === h.k) && !overlaps) H.push(h);
    }
  }
  for (const k of ["qty", "unit", "total", "desc", "lot", "exp", "iva", "disc"]) {
    const same = H.filter((h) => h.k === k);
    if (same.length <= 1) continue;
    // Total: el de más a la derecha; los demás, el de más a la izquierda. Los otros dejan de contar.
    const keep = k === "total" ? [...same].sort((a, b) => b.x1 - a.x1)[0] : [...same].sort((a, b) => a.x0 - b.x0)[0];
    for (const h of same) if (h !== keep) h.k = "x";
  }
  if (!H.some((h) => h.k === "unit")) {
    const value = best.l.t.find((t) => /^VALOR$/.test(strip(t.t)));
    const list = H.find((h) => h.k === "list");
    if (value && H.some((h) => h.k === "total")) H.push({ k: "unit", x0: value.x0, x1: value.x1, text: "VALOR" });
    else if (list) list.k = "unit";
  }
  if (!H.some((h) => h.k === "total")) {
    const value = best.l.t.filter((t) => /^VALOR$/.test(strip(t.t))).pop();
    if (value) H.push({ k: "total", x0: value.x0, x1: value.x1, text: "VALOR" });
  }
  H = H.sort((a, b) => a.x0 - b.x0);
  return H;
};

/** La columna de una palabra: la que más se le cruza o, si ninguna, la más cercana. */
const columnFinder = (H) => (x0, x1) => {
  let found = null;
  let bestDistance = 1e9;
  for (const h of H) {
    const overlap = Math.min(x1, h.x1) - Math.max(x0, h.x0);
    const d = overlap > 0 ? -overlap / Math.min(x1 - x0 + 1, h.x1 - h.x0 + 1) : Math.min(Math.abs(x0 - h.x1), Math.abs(h.x0 - x1));
    if (d < bestDistance) {
      bestDistance = d;
      found = h;
    }
  }
  return found;
};

/** Una línea del cuerpo con sus palabras repartidas por columna. */
const toCells = (line, H, colOf) => {
  const cells = {};
  const words = [];
  for (const t of line.t) {
    let current = null;
    for (const [q, x] of t.ch) {
      if (q === " ") {
        current = null;
        continue;
      }
      if (!current) {
        current = { t: "", x0: x, x1: x, b: t };
        words.push(current);
      }
      current.t += q;
      current.x1 = x;
    }
  }
  const desc = H.find((h) => h.k === "desc");
  const lot = H.find((h) => h.k === "lot");
  let lotPiece = null;
  for (const w of words) {
    let c = colOf(w.x0, w.x1);
    // Una palabra con letras dentro de la descripción es de la descripción.
    if (desc && w.b.x0 < desc.x1 && w.b.x1 > desc.x0 && /[A-Za-z]{3}/.test(w.b.t) && !["unit", "total", "iva", "disc"].includes(c.k) && !(c.k === "qty" && w.b.x0 > desc.x1)) c = desc;
    if (c === lot) {
      // Un solo texto por lote: el que más cae dentro de la columna.
      const overlap = (b) => Math.min(b.x1, lot.x1) - Math.max(b.x0, lot.x0);
      if (lotPiece && lotPiece !== w.b) {
        if (overlap(w.b) <= overlap(lotPiece)) continue;
        cells.lot = [];
      }
      lotPiece = w.b;
    }
    (cells[c.k] ??= []).push(w.t);
  }
  for (const k of Object.keys(cells)) cells[k] = cells[k].join(" ");
  return { y: line.y, h: line.h, cells, text: line.t.map((t) => t.t).join(" "), first: strip(line.t[0].t) };
};

/** Une un producto partido en dos líneas (la descripción en una, los valores en la otra). */
const mergeSplitRows = (body, hh) => {
  for (let i = 0; i + 1 < body.length; i++) {
    const a = body[i];
    const b = body[i + 1];
    const A = a.cells;
    const B = b.cells;
    const noClash = !Object.keys(A).some((k) => k !== "desc" && k !== "x" && B[k] !== undefined);
    const halves = (A.unit && !B.unit && B.desc && (B.code || B.qty)) || (B.unit && !A.unit && A.desc && (A.code || A.qty));
    if (b.y - a.y < hh * 0.8 && noClash && halves) {
      const base = A.desc ? a : b;
      body.splice(i, 2, { ...base, y: (a.y + b.y) / 2, cells: { ...A, ...B, desc: [A.desc, B.desc].filter(Boolean).join(" ") }, text: a.text + " " + b.text });
    }
  }
  for (let i = 0; i + 1 < body.length; i++) {
    const a = body[i];
    const b = body[i + 1];
    const A = a.cells;
    const B = b.cells;
    if (
      b.y - a.y < hh * 1.6 &&
      readNumber(A.qty ?? "") > 0 &&
      /[A-Za-z]{3}/.test(A.desc ?? "") &&
      !A.unit &&
      !A.total &&
      readNumber(B.unit ?? "") > 0 &&
      readNumber(B.total ?? "") > 0 &&
      !(readNumber(B.qty ?? "") > 0) &&
      !B.code
    ) {
      body.splice(i, 2, { ...a, cells: { ...B, ...A, desc: [A.desc, B.qty, B.desc].filter(Boolean).join(" ") }, text: a.text + " " + b.text });
    }
  }
};

/** Dónde termina la tabla: la primera línea que ya es el pie. */
const footerStart = (body) =>
  body.findIndex(
    (l) =>
      END.test(l.first) ||
      /^(SUB ?TOTAL|TOTAL (ITEMS|BRUTO|A PAGAR))/.test(strip(l.text.split(" ").slice(-2).join(" "))) ||
      /\b(SUB ?TOTAL|TOTAL ITEMS|VALOR TOTAL|TOTAL BRUTO)\b/.test(strip(l.text))
  );

/** Lector de importes de la tabla: si los valores traen "$", el primer carácter leído es el signo. */
const moneyReader = (table) => {
  const withSign = table.some((l) => ["list", "unit", "total"].some((k) => /^[$S] ?\d/.test((l.cells[k] ?? "").trim())));
  const clean = (text) => {
    const s = text
      .trim()
      .replace(/^([$S]? ?\d{1,3}) (\d{3}[.,]\d\d)$/, "$1.$2")
      .replace(/(\d{3}) (\d\d)$/, "$1.$2");
    const words = s.split(/ +/).filter((x) => /\d/.test(x));
    return words.length > 1 ? words.sort((a, b) => b.length - a.length)[0] : s;
  };
  return (text) => {
    const c = candidates(clean(text));
    return withSign && c.length > 1 ? [c[1]] : c;
  };
};

/** Renglones: una línea con valor (o con texto, total y cantidad) abre un producto; las siguientes lo completan. */
const collectRows = (table, money, fix) => {
  const rows = [];
  for (const line of table) {
    const c = line.cells;
    const u0 = money(c.unit ?? "");
    const u = u0.length ? u0 : money(c.list ?? "");
    const t = money(c.total ?? "");
    const fixed = fix[Math.round(line.y)];
    if (fixed) c.qty = fixed;
    const q = readNumber(c.qty ?? "");
    const hasText = /[A-Z]{3}/.test(strip(c.desc ?? ""));
    const notLabel = !/^(LOTE|REG\b)/.test(strip(c.code ?? c.desc ?? ""));
    const opensWithValue = u.length && u[0] > 0 && (hasText || c.code) && (t.length || c.qty || c.iva || c.disc !== undefined || c.lot);
    const opensWithTotal = hasText && t.length && t[0] > 0 && q;
    if (notLabel && (opensWithValue || opensWithTotal)) {
      rows.push({ y: line.y, h: line.h, c, u, t, extra: [], text: line.text });
    } else if (rows.length) {
      const previous = rows[rows.length - 1];
      if (line.y - previous.y < previous.h * 9) {
        // Otro lote del mismo producto: lote, cantidad y vencimiento en una línea aparte.
        if (c.lot && q && parseDate(c.exp ?? "")) (previous.sub ??= []).push({ lot: c.lot, qty: q, exp: parseDate(c.exp) });
        else previous.extra.push(line);
      }
    }
  }
  for (const row of rows) {
    const e = row.extra[0];
    if (!e) continue;
    if (!row.t.length && e.cells.total) row.t = money(e.cells.total);
    if (!row.c.iva && /^(5|19)\b/.test(e.cells.iva ?? "")) row.c.iva = e.cells.iva;
  }
  return rows;
};

/** Lote y vencimiento del renglón, de su columna o del texto ("LOTE: …", "VENCE …"). */
const lotAndExpiry = (row, H, lotPrefix) => {
  const all = strip([row.text, ...row.extra.map((e) => e.text)].join(" "));
  let lot = (row.c.lot ?? "").trim();
  let exp = parseDate(row.c.exp ?? "");
  if (!H.some((h) => h.k === "lot")) {
    const m = /LOTE ?(?:N[O0]\.?)? ?[:.]? ?([A-Z0-9][A-Z0-9\-/.]*)/.exec(all);
    lot = m ? m[1] : "";
  }
  if (lotPrefix) lot = lot.replace(/^L ?[.:]? ?/, "");
  lot = strip(lot)
    .replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "")
    .replace(/\s+/g, "");
  if (/^[O0]$/.test(lot)) lot = "";
  if (!exp) {
    const m = /(?:VENCE?|VCMTO|\bV)[ :.]*(.{6,24})/.exec(strip([row.text, ...row.extra.map((e) => (e.cells.lot ?? "") + " " + e.text)].join(" ")));
    exp = m ? parseDate(m[1]) : null;
    if (!exp && (lotPrefix || !H.some((h) => h.k === "exp"))) for (const e of [row, ...row.extra]) exp ??= parseDate((e.text ?? "").replace(/EXP.*/, ""));
  }
  return { lot, exp };
};

/**
 * Comprueba el renglón: cantidad × valor (con o sin descuento o IVA) contra el total. Marca `ok`; si no
 * hay cantidad y el total la da entera, `deducido`; si no cuadra, `alerta`; sin datos, `sin comprobar`.
 */
const checkRow = (row, H, lotPrefix) => {
  const { lot, exp } = lotAndExpiry(row, H, lotPrefix);
  const q0 = readNumber(row.c.qty ?? "");
  const d0 = readNumber((row.c.disc ?? "").replace("%", ""));
  const ivaRaw = readNumber((row.c.iva ?? "").replace("%", ""));
  const discounts = [...new Set([d0 > 0 && d0 < 100 ? d0 : 0, 0])];
  const o = {
    qty: q0,
    unit: row.u[0] ?? null,
    total: row.t[0] ?? null,
    disc: discounts[0],
    iva: ivaRaw > 0 && ivaRaw <= 100 ? ivaRaw : 0,
    lot,
    exp,
    desc: [row.c.desc, ...row.extra.map((e) => e.cells.desc)].filter(Boolean).join(" "),
    code: row.c.code ?? "",
    flag: "sin comprobar",
    ivaEmpty: ivaRaw === null,
    text: [row.text, ...row.extra.map((e) => e.text)].join(" "),
  };
  const subQty = row.sub?.reduce((a, s) => a + s.qty, 0) ?? 0;
  let hit = null;
  for (const q of q0 > 0 ? [q0] : []) {
    for (const u of row.u) {
      for (const t of row.t) {
        for (const d of discounts) {
          const b = (q + subQty) * u;
          if (!hit && (near(t, b) || near(t, b * (1 - d / 100)) || (ivaRaw > 0 && (near(t, b * 1.19) || near(t, b + ivaRaw))))) {
            hit = { qty: q, unit: u, total: t, disc: discounts[0], iva: ivaRaw > 100 ? Math.round((ivaRaw / b) * 100) : o.iva };
          }
        }
      }
    }
  }
  if (hit) {
    Object.assign(o, hit, { flag: "ok" });
    const z = hit.total / ((hit.qty + subQty) * hit.unit) - 1;
    for (const k of [5, 19]) if (Math.abs(z - k / 100) < 2e-4) o.iva = k;
  } else if (!(q0 > 0) && !subQty) {
    for (const u of row.u) {
      for (const t of row.t) {
        for (const d of discounts) {
          const q = t / (u * (1 - d / 100));
          if (o.flag !== "deducido" && q >= 1 && q < 1e5 && isIntegerish(q)) Object.assign(o, { qty: Math.round(q), unit: u, total: t, flag: "deducido" });
        }
      }
    }
    if (o.flag !== "deducido") o.flag = "alerta";
  } else if (row.t.length && row.u.length) {
    // La cantidad leída no cuadra: se deduce del total si tiene las mismas cifras (un dígito mal leído).
    o.flag = "alerta";
    for (const u of row.u) {
      for (const t of row.t) {
        for (const d of discounts) {
          const q = t / (u * (1 - d / 100));
          if (o.flag === "alerta" && q > 1.5 && isIntegerish(q) && String(q0).length === String(Math.round(q)).length) {
            Object.assign(o, { qty: Math.round(q), unit: u, total: t, flag: "deducido" });
          }
        }
      }
    }
  }
  const out = [o];
  for (const s of row.sub ?? []) out.push({ ...o, qty: s.qty, lot: strip(s.lot), exp: s.exp, total: null });
  return out;
};

/**
 * Lee la tabla de la factura.
 * @param {{ w: number, h: number, boxes: object[] }} reading  Lo que devuelve el lector de la foto.
 * @param {Record<number, string>} [fix]  Cantidades vueltas a leer, por altura del renglón.
 * @param {object[]|null} [previousColumns]  Columnas de la página anterior, para una página sin títulos.
 * @returns {{ rows: object[], need: object[], columns: object[], sum: boolean, items: number|null, found: boolean, lines: string[] }}
 */
export const parseInvoice = (reading, fix = {}, previousColumns = null) => {
  const pieces = prepare(reading);
  const lines = group(pieces);
  const lineTexts = lines.map((l) => l.t.map((t) => t.t).join(" "));
  let best = findHeader(lines);
  if (!best || best.s < 6) {
    if (!previousColumns) return { rows: [], need: [], columns: [], sum: false, items: null, found: false, lines: lineTexts };
    best = { l: { y: 0, h: 20, t: [] }, h: previousColumns.map((h) => ({ ...h })) };
  }
  const hy = best.l.y;
  const hh = best.l.h;
  const H = settleColumns(best, lines);
  const colOf = columnFinder(H);
  const body = lines.filter((l) => l.y > hy + hh * 0.7).map((l) => toCells(l, H, colOf));
  mergeSplitRows(body, hh);

  const stop = footerStart(body);
  const table = stop < 0 ? body : body.slice(0, stop);
  const foot = stop < 0 ? [] : body.slice(stop);
  const money = moneyReader(table);
  const rows = collectRows(table, money, fix);

  // Lotes con prefijo "L." (o "V. MES/AAAA" debajo) en toda la columna: el prefijo no es parte del lote.
  const vPrefix = rows.some((r) => r.extra.some((e) => /^V ?[.:]? ?[A-Z]{3,10}\/20/.test(strip(e.cells.lot ?? ""))));
  const lots = rows.map((r) => (r.c.lot ?? "").trim()).filter(Boolean);
  const lotPrefix = vPrefix || (lots.some((x) => /^L ?[.:]/.test(x)) && lots.filter((x) => /^L/.test(x)).length >= lots.length * 0.7);
  const footNumbers = foot
    .flatMap((l) => l.text.split(/\s+(?=[$S]? ?\d)/))
    .flatMap(candidates)
    .filter((x) => x > 50);

  const out = rows.flatMap((row) => checkRow(row, H, lotPrefix));
  // La columna del IVA existe y la celda no se leyó: el renglón no queda comprobado.
  if (H.some((h) => h.k === "iva")) for (const o of out) if (o.flag === "ok" && !o.iva && o.ivaEmpty) o.flag = "sin comprobar";
  // Descuento general: todos los renglones que no cuadran bajan en el mismo porcentaje.
  const bad = out.filter((o) => o.flag === "alerta" && o.qty && o.unit && o.total);
  const drops = bad.map((o) => (1 - o.total / (o.qty * o.unit)) * 100);
  if (bad.length && drops.every((d) => d > 0.5 && d < 60 && Math.abs(d - drops[0]) < 0.05)) {
    for (const o of bad) {
      o.disc = Math.round(drops[0] * 10) / 10;
      o.flag = "ok";
    }
  }
  const net = out.reduce((a, o) => a + (o.qty || 0) * (o.unit || 0) * (1 - o.disc / 100), 0);
  const vat = out.reduce((a, o) => a + (((o.qty || 0) * (o.unit || 0) * (1 - o.disc / 100) * o.iva) / 100), 0);
  const sum = net > 0 && footNumbers.some((x) => Math.abs(x - net) <= 2 || Math.abs(x - net - vat) <= 2);
  if (sum) for (const o of out) if (o.flag !== "ok") o.flag = "ok por total";

  const itemsMatch = /(?:NRO\.? ITEMS|TOTAL ?ITEMS|TOTAL N[O°º]? ?ITEMS|LINEAS O ITEMS|PARTIDAS|NO ARTICULOS) ?:? ?(\d{1,3})\b/.exec(strip(lineTexts.join(" ")));
  // Renglones sin cantidad leída: dónde volver a leerla en la foto.
  const qtyColumn = H.find((h) => h.k === "qty");
  const need = qtyColumn
    ? rows
        .filter((r) => !(readNumber(r.c.qty ?? "") > 0) && !r.sub)
        .map((r) => {
          const cx = (qtyColumn.x0 + qtyColumn.x1) / 2;
          return { y: Math.round(r.y), cx, w: Math.max(qtyColumn.x1 - qtyColumn.x0, 60) * 1.25, h: hh * 1.5, ...pieces.inv(cx, r.y) };
        })
    : [];
  return { rows: out, need, columns: H, sum, items: itemsMatch ? Number(itemsMatch[1]) : null, found: true, lines: lineTexts };
};
