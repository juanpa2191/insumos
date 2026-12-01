// Opciones fijas de clientes y proveedores y el dígito de verificación para mostrar en vivo. El dígito
// que se guarda lo calcula el servidor (common/utils/identityDocument.utils.js); este es solo una vista previa.

export const PERSON_TYPE_OPTIONS = [
  { value: 'NATURAL', label: 'Natural' },
  { value: 'LEGAL', label: 'Jurídica' }
];

const DV_WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

/** Dígito de verificación de la DIAN, o null si el número no es válido para calcularlo. */
export const previewCheckDigit = (raw) => {
  const digits = String(raw ?? '').replace(/[\s.-]/g, '');
  if (!/^\d+$/.test(digits) || digits.length > DV_WEIGHTS.length) return null;
  const sum = [...digits].reverse().reduce((total, digit, index) => total + Number(digit) * DV_WEIGHTS[index], 0);
  const remainder = sum % 11;
  return String(remainder > 1 ? 11 - remainder : remainder);
};

/** Forma básica de un correo (una @, sin espacios, dominio con punto); la validación final es del servidor. */
export const isEmail = (value) => {
  const parts = value.split('@');
  return parts.length === 2 && parts[0].length > 0 && !/\s/.test(value) && parts[1].includes('.') && !parts[1].startsWith('.') && !parts[1].endsWith('.');
};

/** Regla maxLength de react-hook-form con su mensaje. */
export const maxLength = (value) => ({ value, message: `Máximo ${value} caracteres.` });
