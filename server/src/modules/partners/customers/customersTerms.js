// Reglas puras del cliente (docs/specs/SPEC_CLIENTES.md): documento, dígito de verificación, tipo de
// persona y direcciones de entrega. Sin Prisma ni BD: reciben los valores ya validados en forma por
// customers.validation.js y devuelven los datos normalizados, o lanzan un 400 con el motivo. Las prueba
// customersTerms.test.js sin mocks.
import { identityDocumentTypeById } from "../../../common/constants/identityDocumentTypes.constants.js";
import { httpError } from "../../../common/utils/httpError.utils.js";

export const PERSON_TYPES = Object.freeze({ NATURAL: "NATURAL", LEGAL: "LEGAL" });
export const PERSON_TYPE_NAMES = Object.freeze({ NATURAL: "Natural", LEGAL: "Jurídica" });

export const MESSAGES = Object.freeze({
  notFound: "No se encontró el cliente.",
  duplicateDocument: "Ya existe un cliente con ese tipo y número de documento.",
  unknownType: "El tipo de documento no existe.",
  numericOnly: "El número de documento solo admite dígitos.",
  alphanumeric: "El número de documento admite letras y números.",
  nitTooLong: "El NIT admite hasta 15 dígitos, sin el dígito de verificación.",
  addressRequired: "El cliente necesita al menos una dirección de entrega.",
  singleMain: "Solo una dirección puede ser la principal.",
  foreignAddress: "Una de las direcciones no pertenece al cliente.",
  unknownMunicipality: "El municipio no existe.",
});

const badRequest = (message) => httpError(400, message);

/** Pesos de la DIAN para el dígito de verificación, aplicados de derecha a izquierda. */
const DV_WEIGHTS = Object.freeze([3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]);

/** Dígito de verificación del NIT (módulo 11 de la DIAN). Recibe solo dígitos; devuelve un carácter. */
export const checkDigit = (digits) => {
  const reversed = [...String(digits)].reverse();
  if (reversed.length > DV_WEIGHTS.length) throw badRequest(MESSAGES.nitTooLong);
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
    throw badRequest(type.numericOnly ? MESSAGES.numericOnly : MESSAGES.alphanumeric);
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
 * Al menos una dirección y exactamente una principal; con una sola, esa es la principal. El orden es
 * la posición en la lista.
 */
export const resolveAddresses = (addresses) => {
  const list = addresses ?? [];
  if (list.length === 0) throw badRequest(MESSAGES.addressRequired);
  const mains = list.filter((a) => Boolean(a.isMain)).length;
  if (mains > 1) throw badRequest(MESSAGES.singleMain);
  return list.map((a, index) => ({
    cadId: a.cadId ? Number(a.cadId) : null,
    data: {
      cad_name: a.name,
      cad_address: a.address,
      mun_id: Number(a.munId),
      cad_phone: a.phone || null,
      cad_delivery_notes: a.deliveryNotes || null,
      cad_is_main: mains === 0 ? index === 0 : Boolean(a.isMain),
      cad_order: index + 1,
    },
  }));
};

/**
 * Normaliza un cliente.
 * @param {object} input  Valores del body (camelCase), ya validados en forma.
 * @returns {{ data: object, addresses: {cadId: number|null, data: object}[], type: object }}
 */
export const resolveCustomer = (input) => {
  const type = identityDocumentTypeById(input.idtId);
  if (!type) throw badRequest(MESSAGES.unknownType);
  const number = cleanDocument(type, input.documentNumber);
  const personType = type.allowsLegalPerson && input.personType === PERSON_TYPES.LEGAL ? PERSON_TYPES.LEGAL : PERSON_TYPES.NATURAL;

  return {
    type,
    addresses: resolveAddresses(input.addresses),
    data: {
      idt_id: type.id,
      cus_document_number: number,
      cus_check_digit: type.usesCheckDigit ? checkDigit(number) : null,
      cus_person_type: personType,
      cus_business_name: input.businessName,
      cus_trade_name: input.tradeName || null,
      cus_phone: input.phone || null,
      cus_email: input.email || null,
      cus_contact_name: input.contactName || null,
      cus_contact_phone: input.contactPhone || null,
      cus_notes: input.notes || null,
    },
  };
};

/** Texto de las direcciones para la bitácora: "Principal* · CRA 1 # 2-3 · 5001" unidas con " | ". */
export const addressesText = (addresses) =>
  addresses
    .map((a) => [`${a.cad_name}${a.cad_is_main ? "*" : ""}`, a.cad_address, a.mun_id, a.cad_phone, a.cad_delivery_notes].filter(Boolean).join(" · "))
    .join(" | ");
