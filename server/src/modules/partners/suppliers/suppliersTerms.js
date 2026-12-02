// Reglas puras del proveedor (docs/specs/SPEC_PROVEEDORES.md). El documento (dígito de verificación,
// tipo de persona) sale de common/utils/identityDocument.utils.js. Sin Prisma ni BD.
import { IDENTITY_MESSAGES, resolveIdentity } from "../../../common/utils/identityDocument.utils.js";

export const MESSAGES = Object.freeze({
  ...IDENTITY_MESSAGES,
  notFound: "No se encontró el proveedor.",
  hasPurchases: "No se puede eliminar el proveedor: tiene compras registradas. Desactívalo.",
  duplicateDocument: "Ya existe un proveedor con ese tipo y número de documento.",
});

/**
 * Normaliza un proveedor.
 * @param {object} input  Valores del body (camelCase), ya validados en forma.
 * @returns {{ data: object, type: object }}
 */
export const resolveSupplier = (input) => {
  const identity = resolveIdentity(input);
  return {
    type: identity.type,
    data: {
      idt_id: identity.type.id,
      sup_document_number: identity.number,
      sup_check_digit: identity.checkDigit,
      sup_person_type: identity.personType,
      sup_business_name: input.businessName,
      sup_trade_name: input.tradeName || null,
      sup_phone: input.phone || null,
      sup_email: input.email || null,
      sup_address: input.address,
      mun_id: Number(input.munId),
    },
  };
};
