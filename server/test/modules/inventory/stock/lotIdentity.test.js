const { lotIdentity, registrationKey } = await import("../../../../src/modules/inventory/stock/lotIdentity.js");

const product = { prd_sanitary_registration: "INVIMA 2024DM-0028356", tbl_brands: { bra_name: "MARCA P" }, tbl_laboratories: { lab_name: "LAB P" } };

describe("lotIdentity", () => {
  it("un lote con número usa su marca, laboratorio y registro", () => {
    const lot = { lot_number: "L1", lot_sanitary_registration: "INVIMA 2021DM-0023559", tbl_brands: { bra_name: "MARCA L" }, tbl_laboratories: { lab_name: "LAB L" } };
    expect(lotIdentity(lot, product)).toEqual({ brandName: "MARCA L", laboratoryName: "LAB L", sanitaryRegistration: "INVIMA 2021DM-0023559" });
  });

  it("un lote con número y datos vacíos no cae a los del producto", () => {
    const lot = { lot_number: "L1", lot_sanitary_registration: null, tbl_brands: null, tbl_laboratories: null };
    expect(lotIdentity(lot, product)).toEqual({ brandName: null, laboratoryName: null, sanitaryRegistration: null });
  });

  it("sin lote o lote sin número, los del producto", () => {
    const expected = { brandName: "MARCA P", laboratoryName: "LAB P", sanitaryRegistration: "INVIMA 2024DM-0028356" };
    expect(lotIdentity(null, product)).toEqual(expected);
    expect(lotIdentity({ lot_number: null, tbl_brands: { bra_name: "X" } }, product)).toEqual(expected);
  });
});

describe("registrationKey", () => {
  it("compara sin espacios ni mayúsculas; vacío es null", () => {
    expect(registrationKey("  invima 2021dm ")).toBe("INVIMA 2021DM");
    expect(registrationKey("   ")).toBeNull();
    expect(registrationKey(null)).toBeNull();
  });
});
