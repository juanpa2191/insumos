// Comparación de textos para buscadores: sin tildes ni mayúsculas ("bogota" encuentra "BOGOTÁ").

/** Texto en minúsculas y sin tildes ni diéresis. */
export const normalizeText = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** ¿`text` contiene `query`, sin importar tildes ni mayúsculas? */
export const includesText = (text, query) => normalizeText(text).includes(normalizeText(query).trim());
