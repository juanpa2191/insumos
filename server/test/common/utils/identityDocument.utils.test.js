import { IDENTITY_MESSAGES, checkDigit, cleanDocument, formatDocument, resolveIdentity } from "../../../src/common/utils/identityDocument.utils.js";
import { IDENTITY_DOCUMENT_TYPES } from "../../../src/common/constants/identityDocumentTypes.constants.js";

const reason = (fn) => {
  try {
    fn();
  } catch (err) {
    return { status: err.statusCode, message: err.message };
  }
  return null;
};

describe("identityDocument.checkDigit", () => {
  it.each([
    ["800197268", "4"],
    ["890900608", "9"],
    ["85469217", "4"],
  ])("el NIT %s tiene dígito %s", (nit, digit) => {
    expect(checkDigit(nit)).toBe(digit);
  });

  it("un NIT de más de 15 dígitos se rechaza", () => {
    expect(reason(() => checkDigit("1234567890123456"))).toEqual({ status: 400, message: IDENTITY_MESSAGES.nitTooLong });
  });
});

describe("identityDocument.cleanDocument y formatDocument", () => {
  it("quita puntos, guiones y espacios", () => {
    expect(cleanDocument(IDENTITY_DOCUMENT_TYPES.NIT, " 890.900-608 ")).toBe("890900608");
  });

  it("NIT y CC solo admiten dígitos; CE y PA, letras y números en mayúscula", () => {
    expect(reason(() => cleanDocument(IDENTITY_DOCUMENT_TYPES.CC, "12A45"))).toEqual({ status: 400, message: IDENTITY_MESSAGES.numericOnly });
    expect(cleanDocument(IDENTITY_DOCUMENT_TYPES.PA, "ab12345")).toBe("AB12345");
    expect(reason(() => cleanDocument(IDENTITY_DOCUMENT_TYPES.CE, "AB/12"))).toEqual({ status: 400, message: IDENTITY_MESSAGES.alphanumeric });
  });

  it("muestra el NIT agrupado con su dígito, y los demás tal cual", () => {
    expect(formatDocument("900123456", "7")).toBe("900.123.456-7");
    expect(formatDocument("85469217", "4")).toBe("85.469.217-4");
    expect(formatDocument("1036123456", null)).toBe("1036123456");
  });
});

describe("identityDocument.resolveIdentity", () => {
  it("un NIT con persona jurídica guarda el dígito y la persona", () => {
    expect(resolveIdentity({ idtId: 1, documentNumber: "890.900.608", personType: "LEGAL" })).toMatchObject({
      number: "890900608",
      checkDigit: "9",
      personType: "LEGAL",
    });
  });

  it("un pasaporte queda persona natural y sin dígito", () => {
    expect(resolveIdentity({ idtId: 4, documentNumber: "ab123", personType: "LEGAL" })).toMatchObject({ number: "AB123", checkDigit: null, personType: "NATURAL" });
  });

  it("un tipo inexistente se rechaza", () => {
    expect(reason(() => resolveIdentity({ idtId: 9, documentNumber: "1" }))).toEqual({ status: 400, message: IDENTITY_MESSAGES.unknownType });
  });
});
