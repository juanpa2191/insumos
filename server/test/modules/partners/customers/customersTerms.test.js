import {
  MESSAGES,
  addressesText,
  checkDigit,
  cleanDocument,
  formatDocument,
  resolveCustomer,
} from "../../../../src/modules/partners/customers/customersTerms.js";
import { IDENTITY_DOCUMENT_TYPES } from "../../../../src/common/constants/identityDocumentTypes.constants.js";

const address = (extra = {}) => ({ name: "PRINCIPAL", address: "CRA 43A # 1-50", munId: 5001, ...extra });

const customer = (extra = {}) => ({
  idtId: IDENTITY_DOCUMENT_TYPES.NIT.id,
  documentNumber: "890.900.608",
  personType: "LEGAL",
  businessName: "CLÍNICA DE PRUEBA S.A.S.",
  addresses: [address()],
  ...extra,
});

const reason = (fn) => {
  try {
    fn();
  } catch (err) {
    return { status: err.statusCode, message: err.message };
  }
  return null;
};

describe("customersTerms.checkDigit", () => {
  it.each([
    ["800197268", "4"],
    ["890900608", "9"],
    ["85469217", "4"],
  ])("el NIT %s tiene dígito %s", (nit, digit) => {
    expect(checkDigit(nit)).toBe(digit);
  });

  it("un NIT de más de 15 dígitos se rechaza", () => {
    expect(reason(() => checkDigit("1234567890123456"))).toEqual({ status: 400, message: MESSAGES.nitTooLong });
  });
});

describe("customersTerms.cleanDocument y formatDocument", () => {
  it("quita puntos, guiones y espacios", () => {
    expect(cleanDocument(IDENTITY_DOCUMENT_TYPES.NIT, " 890.900-608 ")).toBe("890900608");
  });

  it("NIT y CC solo admiten dígitos; CE y PA, letras y números en mayúscula", () => {
    expect(reason(() => cleanDocument(IDENTITY_DOCUMENT_TYPES.CC, "12A45"))).toEqual({ status: 400, message: MESSAGES.numericOnly });
    expect(cleanDocument(IDENTITY_DOCUMENT_TYPES.PA, "ab12345")).toBe("AB12345");
    expect(reason(() => cleanDocument(IDENTITY_DOCUMENT_TYPES.CE, "AB/12"))).toEqual({ status: 400, message: MESSAGES.alphanumeric });
  });

  it("muestra el NIT agrupado con su dígito, y los demás tal cual", () => {
    expect(formatDocument("900123456", "7")).toBe("900.123.456-7");
    expect(formatDocument("85469217", "4")).toBe("85.469.217-4");
    expect(formatDocument("1036123456", null)).toBe("1036123456");
  });
});

describe("customersTerms.resolveCustomer", () => {
  it("un NIT válido guarda el número limpio, el dígito calculado y persona jurídica", () => {
    const { data, addresses } = resolveCustomer(customer());
    expect(data).toMatchObject({ idt_id: 1, cus_document_number: "890900608", cus_check_digit: "9", cus_person_type: "LEGAL", cus_email: null });
    expect(addresses).toEqual([
      {
        cadId: null,
        data: { cad_name: "PRINCIPAL", cad_address: "CRA 43A # 1-50", mun_id: 5001, cad_phone: null, cad_delivery_notes: null, cad_is_main: true, cad_order: 1 },
      },
    ]);
  });

  it("una cédula con persona jurídica queda natural y sin dígito", () => {
    const { data } = resolveCustomer(customer({ idtId: IDENTITY_DOCUMENT_TYPES.CC.id, documentNumber: "1036123456" }));
    expect(data).toMatchObject({ cus_person_type: "NATURAL", cus_check_digit: null });
  });

  it("un tipo inexistente se rechaza", () => {
    expect(reason(() => resolveCustomer(customer({ idtId: 99 })))).toEqual({ status: 400, message: MESSAGES.unknownType });
  });

  it("sin direcciones se rechaza", () => {
    expect(reason(() => resolveCustomer(customer({ addresses: [] })))).toEqual({ status: 400, message: MESSAGES.addressRequired });
  });

  it("dos principales se rechazan", () => {
    const addresses = [address({ isMain: true }), address({ name: "SEDE 2", isMain: true })];
    expect(reason(() => resolveCustomer(customer({ addresses })))).toEqual({ status: 400, message: MESSAGES.singleMain });
  });

  it("sin principal marcada, la primera queda principal; el orden sigue la lista", () => {
    const { addresses } = resolveCustomer(customer({ addresses: [address(), address({ name: "SEDE 2", cadId: 7 })] }));
    expect(addresses.map((a) => [a.cadId, a.data.cad_is_main, a.data.cad_order])).toEqual([
      [null, true, 1],
      [7, false, 2],
    ]);
  });

  it("la principal marcada se respeta aunque no sea la primera", () => {
    const { addresses } = resolveCustomer(customer({ addresses: [address(), address({ name: "SEDE 2", isMain: true })] }));
    expect(addresses.map((a) => a.data.cad_is_main)).toEqual([false, true]);
  });
});

describe("customersTerms.addressesText", () => {
  it("resume las direcciones para la bitácora", () => {
    const text = addressesText([
      { cad_name: "PRINCIPAL", cad_address: "CRA 1", mun_id: 5001, cad_is_main: true, cad_phone: null, cad_delivery_notes: null },
      { cad_name: "SEDE", cad_address: "CL 2", mun_id: 5266, cad_is_main: false, cad_phone: "604", cad_delivery_notes: null },
    ]);
    expect(text).toBe("PRINCIPAL* · CRA 1 · 5001 | SEDE · CL 2 · 5266 · 604");
  });
});
