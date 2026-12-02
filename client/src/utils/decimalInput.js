// Escritura de importes y porcentajes (DEC-024), sin Number: se escribe con el formato local
// ("1.234,5") y el formulario guarda el texto canónico que recibe el servidor ("1234.50").
// Se acepta también el punto como decimal cuando no puede ser separador de miles ("1500.50").

const MAX_INTEGER_DIGITS = 16;

/** Deja solo lo que puede formar un número: dígitos, punto, coma y signo menos. */
export const sanitizeDecimalTyping = (text) => String(text ?? '').replace(/[^\d.,-]/g, '');

/** Separa entero y decimales según el formato local, o con punto decimal si es inequívoco. */
const splitParts = (text) => {
  if (text.includes(',')) {
    const [integer, ...rest] = text.split(',');
    return rest.length > 1 ? null : { integer: integer.replaceAll('.', ''), decimals: rest[0] ?? '' };
  }
  const dots = text.split('.').length - 1;
  if (dots === 0) return { integer: text, decimals: '' };
  // "1.234" o "1.234.567": separadores de miles. "1500.5" o "0.75": punto decimal.
  if (/^\d{1,3}(\.\d{3})+$/.test(text)) return { integer: text.replaceAll('.', ''), decimals: '' };
  if (dots === 1) {
    const [integer, decimals] = text.split('.');
    return { integer, decimals };
  }
  return null;
};

/**
 * Lo escrito → texto canónico ("1234.50"), '' si está vacío, o null si no es un número válido
 * (más decimales que `scale`, signo no permitido, demasiados dígitos).
 */
export const parseDecimalInput = (text, { scale = 2, allowNegative = false } = {}) => {
  const raw = sanitizeDecimalTyping(text).trim();
  if (raw === '') return '';
  const negative = raw.startsWith('-');
  if (negative && !allowNegative) return null;
  const body = negative ? raw.slice(1) : raw;
  if (body.includes('-')) return null;
  const parts = splitParts(body);
  if (!parts) return null;
  const { integer, decimals } = parts;
  if (!/^\d*$/.test(integer) || !/^\d*$/.test(decimals) || (integer === '' && decimals === '')) return null;
  if (decimals.length > scale) return null;
  let start = 0;
  while (start < integer.length - 1 && integer[start] === '0') start += 1;
  const digits = integer.slice(start) || '0';
  if (digits.length > MAX_INTEGER_DIGITS) return null;
  const fraction = scale > 0 ? `.${decimals.padEnd(scale, '0')}` : '';
  const sign = negative && (/[1-9]/.test(digits) || /[1-9]/.test(decimals)) ? '-' : '';
  return `${sign}${digits}${fraction}`;
};

/** Texto canónico → texto para editar, con coma decimal y sin ceros finales ("1234.50" → "1234,5"). */
export const decimalInputText = (value) => {
  if (value === null || value === undefined || value === '') return '';
  const [integer, decimals = ''] = String(value).split('.');
  let end = decimals.length;
  while (end > 0 && decimals[end - 1] === '0') end -= 1;
  const trimmed = decimals.slice(0, end);
  return trimmed ? `${integer},${trimmed}` : integer;
};
