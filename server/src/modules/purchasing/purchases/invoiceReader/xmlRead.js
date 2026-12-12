// Lector de XML estricto y sin dependencias para la factura electrónica (DESGLOSE_LECTURA_XML). Rechaza
// DTD y entidades declaradas: sin entidades externas ni expansión (XXE, "billion laughs"). Solo entiende
// lo que trae un UBL: elementos, atributos, texto, CDATA, comentarios e instrucciones de proceso. Los
// nombres quedan sin prefijo de espacio de nombres ("cbc:ID" → "ID").

const MAX_DEPTH = 64;
const MAX_NODES = 200_000;
const PREDEFINED = Object.freeze({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" });
const NAME = /^[A-Za-z_][\w.:-]*/;

export class XmlReadError extends Error {}

const fail = (why) => {
  throw new XmlReadError(why);
};

const localName = (name) => name.slice(name.indexOf(":") + 1);

/** Texto con entidades → texto. Solo las predefinidas y las numéricas. */
const decode = (text) =>
  text.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);?/g, (whole, ref) => {
    if (!whole.endsWith(";")) fail("entidad sin cerrar");
    if (ref.startsWith("#x")) return String.fromCodePoint(Number.parseInt(ref.slice(2), 16));
    if (ref.startsWith("#")) return String.fromCodePoint(Number.parseInt(ref.slice(1), 10));
    if (!(ref in PREDEFINED)) fail(`entidad no permitida: ${ref}`);
    return PREDEFINED[ref];
  });

const indexAfter = (xml, from, token) => {
  const at = xml.indexOf(token, from);
  if (at < 0) fail(`falta ${token}`);
  return at + token.length;
};

/** Atributos de una etiqueta de apertura: `a="1" b='2'`. */
const readAttributes = (source) => {
  const attrs = {};
  const re = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let rest = source;
  let m;
  while ((m = re.exec(source))) {
    attrs[localName(m[1])] = decode(m[3] ?? m[4]);
    rest = rest.replace(m[0], "");
  }
  if (rest.trim()) fail("atributo mal formado");
  return attrs;
};

/** Texto entre etiquetas: solo dentro del elemento raíz (fuera, solo espacios). */
const addText = (state, text) => {
  if (state.stack.length === 1) {
    if (text.trim()) fail("texto fuera del elemento raíz");
  } else state.stack.at(-1).text += decode(text);
};

const readCdata = (state, xml, i) => {
  const end = indexAfter(xml, i, "]]>");
  if (state.stack.length === 1) fail("CDATA fuera del elemento raíz");
  state.stack.at(-1).text += xml.slice(i + 9, end - 3);
  return end;
};

const readClose = (state, xml, i) => {
  const end = indexAfter(xml, i, ">");
  const name = xml.slice(i + 2, end - 1).trim();
  if (state.stack.length === 1 || state.stack.at(-1).rawName !== name) fail(`cierre inesperado: ${name}`);
  state.stack.pop();
  return end;
};

const readOpen = (state, xml, i) => {
  const end = indexAfter(xml, i, ">");
  const body = xml.slice(i + 1, end - 1);
  const selfClosing = body.endsWith("/");
  const inner = selfClosing ? body.slice(0, -1) : body;
  const name = NAME.exec(inner)?.[0];
  if (!name) fail("etiqueta mal formada");
  if (state.stack.length === 1 && state.root.children.length) fail("más de un elemento raíz");
  state.nodes += 1;
  if (state.nodes > MAX_NODES) fail("demasiados elementos");
  const node = { name: localName(name), rawName: name, attrs: readAttributes(inner.slice(name.length)), children: [], text: "" };
  state.stack.at(-1).children.push(node);
  if (!selfClosing) {
    if (state.stack.length > MAX_DEPTH) fail("demasiada profundidad");
    state.stack.push(node);
  }
  return end;
};

/** Lee lo que empieza en `<` y devuelve dónde sigue. */
const readMarkup = (state, xml, i) => {
  if (xml.startsWith("<?", i)) return indexAfter(xml, i, "?>");
  if (xml.startsWith("<!--", i)) return indexAfter(xml, i, "-->");
  if (xml.startsWith("<![CDATA[", i)) return readCdata(state, xml, i);
  if (xml.startsWith("</", i)) return readClose(state, xml, i);
  return readOpen(state, xml, i);
};

/**
 * XML → árbol `{ name, attrs, children, text }`. Lanza XmlReadError si no está bien formado o trae DTD.
 * @param {string} input
 */
export const readXml = (input) => {
  const xml = String(input).replace(/^\uFEFF/, "");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fail("DTD no permitida");
  const root = { name: "#document", attrs: {}, children: [], text: "" };
  const state = { root, stack: [root], nodes: 0 };
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      addText(state, xml.slice(i));
      break;
    }
    if (lt > i) addText(state, xml.slice(i, lt));
    i = readMarkup(state, xml, lt);
  }
  if (state.stack.length !== 1 || root.children.length !== 1) fail("documento incompleto");
  return root.children[0];
};

/** Primer descendiente directo por la ruta de nombres locales: `first(line, "Item", "Description")`. */
export const first = (node, ...path) => {
  let current = node;
  for (const name of path) {
    current = current?.children.find((c) => c.name === name);
    if (!current) return null;
  }
  return current;
};

/** Todos los hijos directos con ese nombre. */
export const all = (node, name) => node?.children.filter((c) => c.name === name) ?? [];

/** Texto recortado del nodo en la ruta, o null. */
export const textAt = (node, ...path) => {
  const found = first(node, ...path);
  const text = found?.text.trim();
  return text ? text : null;
};

/** Primer descendiente (a cualquier profundidad) con ese nombre. */
export const find = (node, name) => {
  if (!node) return null;
  for (const child of node.children) {
    if (child.name === name) return child;
    const deeper = find(child, name);
    if (deeper) return deeper;
  }
  return null;
};
