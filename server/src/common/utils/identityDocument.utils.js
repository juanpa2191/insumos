// Documento de identidad de un tercero (cliente o proveedor): limpieza del número, dígito de
// verificación de la DIAN, tipo de persona y formato para mostrar (docs/specs/SPEC_CLIENTES.md,
// SPEC_PROVEEDORES.md). Funciones puras: sin Prisma ni BD.
import { identityDocumentTypeById } from "../constants/identityDocumentTypes.constants.js";
import { httpError } from "./httpError.utils.js";

export const PERSON_TYPES = Object.freeze({ NATURAL: "NATURAL", LEGAL: "LEGAL" });
export const PERSON_TYPE_NAMES = Object.freeze({ NATURAL: "Natural", LEGAL: "Jurídica" });

export const IDENTITY_MESSAGES = Object.freeze({
  unknownType: "El tipo de documento no existe.",
  numericOnly: "El número de documento solo admite dígitos.",
  alphanumeric: "El número de documento admite letras y números.",
  nitTooLong: "El NIT admite hasta 15 dígitos, sin el dígito de verificación.",
});

const badRequest = (message) => httpError(400, message);

/** Pesos de la DIAN para el dígito de verificación, aplicados de derecha a izquierda. */
const DV_WEIGHTS = Object.freeze([3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]);

/** Dígito de verificación del NIT (módulo 11 de la DIAN). Recibe solo dígitos; devuelve un carácter. */
export const checkDigit = (digits) => {
  const reversed = [...String(digits)].reverse();
  if (reversed.length > DV_WEIGHTS.length) throw badRequest(IDENTITY_MESSAGES.nitTooLong);
  const sum = reversed.reduce((total, digit, index) => total + Number(digit) * DV_WEIGHTS[index], 0);
  const remainder = sum % 11;
  return String(remainder > 1 ? 11 - remainder : remainder);
};

/** Quita puntos, guiones y espacios y pasa a mayúsculas; valida los caracteres según el tipo. */
export const cleanDocument = (type, raw) => {
  const clean = String(raw ?? "")
    .replaceAll(/[\s.-]/g, "")
    .toUpperCase();
  if (type.numericOnly ? !/^\d+$/.test(clean) : !/^[A-Z0-9]+$/.test(clean)) {
    throw badRequest(type.numericOnly ? IDENTITY_MESSAGES.numericOnly : IDENTITY_MESSAGES.alphanumeric);
  }
  return clean;
};

/** "900123456" + "7" → "900.123.456-7"; sin dígito, el número tal cual. */
export const formatDocument = (number, digit) => {
  if (digit === null || digit === undefined) return number;
  const groups = [];
  for (let end = number.length; end > 0; end -= 3) groups.unshift(number.slice(Math.max(end - 3, 0), end));
  return `${groups.join(".")}-${digit}`;
};

/**
 * Documento normalizado: tipo existente, número limpio, dígito si el tipo lo usa y persona natural
 * forzada si el tipo no admite jurídica.
 * @returns {{ type: object, number: string, checkDigit: string|null, personType: string }}
 */
export const resolveIdentity = ({ idtId, documentNumber, personType }) => {
  const type = identityDocumentTypeById(idtId);
  if (!type) throw badRequest(IDENTITY_MESSAGES.unknownType);
  const number = cleanDocument(type, documentNumber);
  return {
    type,
    number,
    checkDigit: type.usesCheckDigit ? checkDigit(number) : null,
    personType: type.allowsLegalPerson && personType === PERSON_TYPES.LEGAL ? PERSON_TYPES.LEGAL : PERSON_TYPES.NATURAL,
  };
};
