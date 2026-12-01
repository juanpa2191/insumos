// Tipos de documento de identidad de los clientes (docs/specs/SPEC_CLIENTES.md). Catálogo versionado
// con el código, como los tipos de producto: la migración 0016 los siembra, seed.js los repara, y
// test/common/constants/catalogs.test.js verifica que coincidan. Las reglas del cliente leen estos
// indicadores, nunca el id ni el nombre.
//
// - dianCode:          código del tipo en la factura electrónica.
// - usesCheckDigit:    el servidor calcula el dígito de verificación (NIT); el número es solo dígitos.
// - allowsLegalPerson: admite persona jurídica; si no, el cliente queda como persona natural.
// - numericOnly:       el número admite solo dígitos (NIT y CC); si no, letras y números (CE, PA).

const type = (id, key, name, dianCode, usesCheckDigit, allowsLegalPerson, numericOnly) =>
  Object.freeze({ id, key, name, dianCode, usesCheckDigit, allowsLegalPerson, numericOnly });

export const IDENTITY_DOCUMENT_TYPES = Object.freeze({
  NIT: type(1, "NIT", "NIT", "31", true, true, true),
  CC: type(2, "CC", "Cédula de ciudadanía", "13", false, false, true),
  CE: type(3, "CE", "Cédula de extranjería", "22", false, false, false),
  PA: type(4, "PA", "Pasaporte", "41", false, false, false),
});

const BY_ID = new Map(Object.values(IDENTITY_DOCUMENT_TYPES).map((t) => [t.id, t]));

/** El tipo por id, o undefined si no existe. */
export const identityDocumentTypeById = (id) => BY_ID.get(Number(id));

/** Fila de tbl_identity_document_types para el seed (y para comparar con la migración). */
export const identityDocumentTypeRow = (t) => ({
  idt_id: t.id,
  idt_key: t.key,
  idt_name: t.name,
  idt_dian_code: t.dianCode,
  idt_uses_check_digit: t.usesCheckDigit,
  idt_allows_legal_person: t.allowsLegalPerson,
});
