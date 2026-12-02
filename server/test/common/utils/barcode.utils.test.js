import { gs1Date, isValidGtin, normalizeGtin, parseBarcode } from "../../../src/common/utils/barcode.utils.js";

const GS = "\u001D";

describe("barcode.utils", () => {
  it("valida el dígito de control de EAN-13, UPC-A, EAN-8 y GTIN-14", () => {
    expect(isValidGtin("4006381333931")).toBe(true);
    expect(isValidGtin("036000291452")).toBe(true);
    expect(isValidGtin("96385074")).toBe(true);
    expect(isValidGtin("04006381333931")).toBe(true);
    expect(isValidGtin("4006381333932")).toBe(false);
    expect(isValidGtin("ABC")).toBe(false);
    expect(isValidGtin("12345")).toBe(false);
  });

  it("normaliza un GTIN a 14 dígitos", () => {
    expect(normalizeGtin("4006381333931")).toBe("04006381333931");
    expect(normalizeGtin("96385074")).toBe("00000096385074");
    expect(normalizeGtin("12345")).toBeNull();
  });

  it("el EAN-13 de la caja y el GTIN del DataMatrix dan el mismo código", () => {
    const box = parseBarcode("4006381333931");
    const matrix = parseBarcode(`0104006381333931${"17"}271231${"10"}AB12`);
    expect(box).toEqual({ code: "04006381333931", isGtin: true, lotNumber: null, expiryDate: null, serial: null });
    expect(matrix.code).toBe(box.code);
  });

  it("GS1 crudo con separador: lote, vencimiento y serial", () => {
    const read = parseBarcode(`010400638133393110lot-7${GS}17280615${"21"}SN99`);
    expect(read).toEqual({ code: "04006381333931", isGtin: true, lotNumber: "LOT-7", expiryDate: "2028-06-15", serial: "SN99" });
  });

  it("GS1 crudo sin separador: el lote al final se lee completo", () => {
    expect(parseBarcode("01040063813339311727020010A1B2C3")).toMatchObject({ lotNumber: "A1B2C3", expiryDate: "2027-02-28" });
  });

  it("GS1 en forma legible con paréntesis", () => {
    expect(parseBarcode("(01)04006381333931(17)260900(10)X-1")).toMatchObject({ code: "04006381333931", lotNumber: "X-1", expiryDate: "2026-09-30" });
  });

  it("quita el identificador de simbología y los saltos de línea", () => {
    expect(parseBarcode("]C10104006381333931\r\n").code).toBe("04006381333931");
  });

  it("un código que no es GTIN queda en mayúsculas", () => {
    expect(parseBarcode(" int-0042 ")).toMatchObject({ code: "INT-0042", isGtin: false });
    expect(parseBarcode("")).toMatchObject({ code: "" });
  });

  it("fechas GS1: día 00 es fin de mes, mes inválido es null", () => {
    expect(gs1Date("280200")).toBe("2028-02-29");
    expect(gs1Date("281301")).toBeNull();
    expect(gs1Date("270231")).toBeNull();
  });
});
