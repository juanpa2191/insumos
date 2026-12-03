import {
  addDaysText,
  assertCreditLimit,
  assertDraft,
  assertTransition,
  conceptLines,
  customerSnapshot,
  documentNumber,
  expiryText,
  lineDescription,
  nextNumber,
  netTotal,
  parseDocumentNumber,
  registrationText,
  returnableLines,
  returnLines,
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

  // — Notas (DESGLOSE_COBRO_ETAPA2) —

  it("transiciones de la nota: se emite desde el borrador; solo el borrador se edita o elimina", () => {
    expect(assertTransition("issue", "DRAFT", "CREDIT_NOTE").to).toBe("ISSUED");
    expect(() => assertTransition("issue", "ISSUED", "DEBIT_NOTE")).toThrow("La nota débito ya está emitida.");
    expect(() => assertTransition("cancel", "DRAFT", "CREDIT_NOTE")).toThrow("No se puede anular una nota crédito borrador.");
    expect(() => assertDraft("DRAFT", "CREDIT_NOTE", "edita")).not.toThrow();
    expect(() => assertDraft("ISSUED", "CREDIT_NOTE", "edita")).toThrow("Solo se edita una nota crédito en borrador.");
  });

  it("conceptos: cantidad 1, precio = valor, sin IVA; vacío o valor 0 se rechazan", () => {
    const [line] = conceptLines([{ concept: "  Descuento por pronto pago ", amount: "15000.5" }]);
    expect(line.data).toMatchObject({ bdl_order: 1, bdl_name: "Descuento por pronto pago", bdl_concept: "Descuento por pronto pago", bdl_quantity: 1, bdl_restock: null });
    expect(line.data.bdl_total.toFixed(2)).toBe("15000.50");
    expect(() => conceptLines([])).toThrow("Agrega al menos un concepto con su valor.");
    expect(() => conceptLines([{ concept: "X", amount: "0" }])).toThrow("El valor de cada concepto debe ser mayor que 0.");
  });

  const accountLines = [
    { sll_id: 11, prd_id: 7, lot_id: 70, bdl_item_code: "35", bdl_name: "GASA", bdl_description: "LOTE A.", bdl_quantity: 5, bdl_unit_price: "1000.00", bdl_vat_rate: "0.00" },
    { sll_id: 12, prd_id: 8, lot_id: 80, bdl_item_code: "EQ-1", bdl_name: "MONITOR", bdl_description: null, bdl_quantity: 2, bdl_unit_price: "500000.00", bdl_vat_rate: "0.00" },
  ];
  const saleSerials = new Map([
    [
      12,
      [
        { serId: 1, serial: "S1" },
        { serId: 2, serial: "S2" },
      ],
    ],
  ]);

  it("devolvible: despachado − devuelto en notas emitidas, y los seriales que no se han devuelto", () => {
    const returnable = returnableLines(accountLines, [{ sll_id: 11, bdl_quantity: 2 }, { sll_id: 12, bdl_quantity: 1, serIds: [1] }], saleSerials);
    expect(returnable.get(11)).toMatchObject({ dispatched: 5, returned: 2, available: 3, tracksSerial: false });
    expect(returnable.get(12)).toMatchObject({ dispatched: 2, returned: 1, available: 1, tracksSerial: true, serials: [{ serId: 2, serial: "S2" }] });
  });

  it("devolución: al precio de la venta, cantidad tope, seriales exactos, vuelve a existencias por defecto", () => {
    const returnable = returnableLines(accountLines, [{ sll_id: 11, bdl_quantity: 2 }], saleSerials);
    const lines = returnLines(
      [
        { sllId: 11, quantity: 3 },
        { sllId: 12, quantity: 1, restock: false, serIds: [2] },
      ],
      returnable
    );
    expect(lines[0].data).toMatchObject({ sll_id: 11, lot_id: 70, bdl_quantity: 3, bdl_restock: true });
    expect(lines[0].data.bdl_total.toFixed(2)).toBe("3000.00");
    expect(lines[1]).toMatchObject({ serIds: [2], data: { bdl_restock: false, bdl_order: 2 } });
    expect(() => returnLines([{ sllId: 11, quantity: 4 }], returnable, new Map([[70, "A"]]))).toThrow("De 35, lote A, se despacharon 5 y ya se devolvieron 2.");
    expect(() => returnLines([{ sllId: 12, quantity: 2, serIds: [1] }], returnable)).toThrow("Elige 2 seriales de EQ-1 para devolver.");
    expect(() => returnLines([{ sllId: 12, quantity: 1, serIds: [9] }], returnable)).toThrow("Un serial elegido de EQ-1 no salió en esa línea o ya se devolvió.");
    expect(() => returnLines([{ sllId: 99, quantity: 1 }], returnable)).toThrow("La línea a devolver no es de la cuenta de cobro.");
    expect(() =>
      returnLines(
        [
          { sllId: 11, quantity: 1 },
          { sllId: 11, quantity: 1 },
        ],
        returnable
      )
    ).toThrow("Una línea de la cuenta está repetida en la devolución.");
  });

  it("total neto y tope de la nota crédito: cuenta + débitos − créditos emitidos (INV-B5)", () => {
    const notes = [
      { bdo_type: "DEBIT_NOTE", bdo_state: "ISSUED", bdo_total: "20000" },
      { bdo_type: "CREDIT_NOTE", bdo_state: "ISSUED", bdo_total: "50000" },
      { bdo_type: "CREDIT_NOTE", bdo_state: "CANCELLED", bdo_total: "90000" },
      { bdo_type: "CREDIT_NOTE", bdo_state: "DRAFT", bdo_total: "90000" },
    ];
    expect(netTotal("100000", notes).toFixed(2)).toBe("70000.00");
    expect(assertCreditLimit({ total: "70000", accountTotal: "100000", notes, accountText: "CC-6325" }).toFixed(2)).toBe("70000.00");
    expect(() => assertCreditLimit({ total: "70000.01", accountTotal: "100000", notes, accountText: "CC-6325" })).toThrow("La nota supera lo facturado en la cuenta CC-6325 ($ 70.000,00).");
  });
});
