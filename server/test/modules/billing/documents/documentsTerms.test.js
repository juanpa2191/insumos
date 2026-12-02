import {
  addDaysText,
  assertTransition,
  customerSnapshot,
  documentNumber,
  expiryText,
  lineDescription,
  nextNumber,
  parseDocumentNumber,
  registrationText,
} from "../../../../src/modules/billing/documents/documentsTerms.js";

describe("documentsTerms", () => {
  it("número visible y su lectura", () => {
    expect(documentNumber("CHARGE_ACCOUNT", 6325)).toBe("CC-6325");
    expect(documentNumber("CREDIT_NOTE", 1)).toBe("NC-1");
    expect(documentNumber("CHARGE_ACCOUNT", null)).toBeNull();
    expect(parseDocumentNumber("CC-6325")).toBe(6325);
    expect(parseDocumentNumber(" cc 6325 ")).toBe(6325);
    expect(parseDocumentNumber("6325")).toBe(6325);
    expect(parseDocumentNumber("V-6325")).toBeNull();
    expect(parseDocumentNumber("0")).toBeNull();
  });

  it("siguiente número: el mayor entre el primero de Parámetros y el último + 1 (P1)", () => {
    expect(nextNumber("6325", null)).toBe(6325);
    expect(nextNumber("6325", 6325)).toBe(6326);
    // Si se emitieron cuentas a mano, se sube el parámetro y el sistema salta.
    expect(nextNumber("6400", 6330)).toBe(6400);
    // Bajar el parámetro no reutiliza números.
    expect(nextNumber("100", 6330)).toBe(6331);
  });

  it("transiciones: emitir desde ninguno, anular solo lo emitido", () => {
    expect(assertTransition("issue", null).to).toBe("ISSUED");
    expect(assertTransition("cancel", "ISSUED").to).toBe("CANCELLED");
    expect(() => assertTransition("cancel", "CANCELLED")).toThrow("La cuenta de cobro ya está anulada.");
    expect(() => assertTransition("issue", "ISSUED")).toThrow("La cuenta de cobro ya está emitida.");
  });

  it("fechas: vencimiento por días y vencimiento del lote como en la muestra", () => {
    expect(addDaysText("2026-12-28", 7)).toBe("2027-01-04");
    expect(expiryText(new Date("2028-10-30T00:00:00.000Z"))).toBe("30.OCT.2028");
    expect(expiryText("2026-01-05")).toBe("05.ENE.2026");
    expect(expiryText(null)).toBeNull();
  });

  it("descripción de la línea: vencimiento, lote, marca, laboratorio y un solo registro; sin la descripción libre", () => {
    expect(
      lineDescription({
        description: "DIFENHIDRAMINA … LOTE 250-9001. VENCIMIENTO 30.OCT.2028. REG ICA 2495-DB.",
        laboratory: "NOCAR",
        brand: "ANHISTAN",
        lotNumber: "250-9001",
        expiryDate: new Date("2028-10-30T00:00:00.000Z"),
        tracksExpiry: true,
        sanitaryRegistration: "REG ICA 2495-DB",
        usage: "VETERINARY",
      })
    ).toBe("VENCIMIENTO 30.OCT.2028. LOTE 250-9001. MARCA ANHISTAN. LABORATORIO NOCAR. REG ICA 2495-DB.");
  });

  it("descripción: vencimiento no aplica; un servicio sin datos no imprime nada", () => {
    expect(lineDescription({ brand: "GENÉRICA", lotNumber: "05-2024", tracksExpiry: false })).toBe("VENCIMIENTO NO APLICA. LOTE 05-2024. MARCA GENÉRICA.");
    expect(lineDescription({ description: "ENTREGA RÁPIDA" })).toBeNull();
    expect(lineDescription({})).toBeNull();
  });

  it("registro sanitario: uno solo, INVIMA o ICA, sin repetir el tipo", () => {
    expect(registrationText("INVIMA 2018DM-0019166")).toBe("REG INVIMA 2018DM-0019166");
    expect(registrationText("REG ICA 2495-DB", "VETERINARY")).toBe("REG ICA 2495-DB");
    expect(registrationText("REGISTRO ICA N. 1234")).toBe("REGISTRO ICA N. 1234");
    expect(registrationText("ICA 2495-DB")).toBe("REG ICA 2495-DB");
    expect(registrationText("2495-DB", "VETERINARY")).toBe("REG ICA 2495-DB");
    expect(registrationText("2018DM-0019166", "HUMAN")).toBe("REG INVIMA 2018DM-0019166");
    expect(registrationText("NO REQUIERE")).toBeNull();
    expect(registrationText(null)).toBeNull();
  });

  it("copia del cliente con la dirección de la venta", () => {
    const snapshot = customerSnapshot(
      {
        cus_document_number: "900123456",
        cus_check_digit: "7",
        cus_business_name: "CLÍNICA X",
        cus_trade_name: null,
        cus_phone: null,
        cus_email: null,
        cus_contact_name: "ANA",
        cus_contact_phone: "300",
        tbl_identity_document_types: { idt_key: "NIT" },
      },
      { cad_address: "CALLE 1", cad_phone: "604", tbl_municipalities: { mun_name: "MEDELLÍN", tbl_departments: { dep_name: "ANTIOQUIA" } } }
    );
    expect(snapshot).toEqual({
      documentType: "NIT",
      document: "900.123.456-7",
      businessName: "CLÍNICA X",
      tradeName: null,
      phone: "604",
      email: null,
      contactName: "ANA",
      contactPhone: "300",
      address: "CALLE 1, MEDELLÍN, ANTIOQUIA",
    });
  });
});
