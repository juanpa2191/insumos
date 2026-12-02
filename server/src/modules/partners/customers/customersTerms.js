// Reglas puras del cliente (docs/specs/SPEC_CLIENTES.md): direcciones de entrega y armado de los datos.
// El documento (dígito de verificación, tipo de persona) sale de common/utils/identityDocument.utils.js.
// Sin Prisma ni BD: reciben los valores ya validados en forma por customers.validation.js y devuelven
// los datos normalizados, o lanzan un 400 con el motivo. Las prueba customersTerms.test.js sin mocks.
import { httpError } from "../../../common/utils/httpError.utils.js";
import { IDENTITY_MESSAGES, resolveIdentity } from "../../../common/utils/identityDocument.utils.js";

export { formatDocument, PERSON_TYPE_NAMES, PERSON_TYPES } from "../../../common/utils/identityDocument.utils.js";

export const MESSAGES = Object.freeze({
  ...IDENTITY_MESSAGES,
  notFound: "No se encontró el cliente.",
  duplicateDocument: "Ya existe un cliente con ese tipo y número de documento.",
  addressRequired: "El cliente necesita al menos una dirección de entrega.",
  singleMain: "Solo una dirección puede ser la principal.",
  foreignAddress: "Una de las direcciones no pertenece al cliente.",
  hasSales: "No se puede eliminar el cliente: tiene ventas registradas. Desactívalo.",
});

const badRequest = (message) => httpError(400, message);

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
  const identity = resolveIdentity(input);

  return {
    type: identity.type,
    addresses: resolveAddresses(input.addresses),
    data: {
      idt_id: identity.type.id,
      cus_document_number: identity.number,
      cus_check_digit: identity.checkDigit,
      cus_person_type: identity.personType,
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
