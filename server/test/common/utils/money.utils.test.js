import {
  averageMoney,
  toPesos,
  discountedLineAmounts,
  isDiscountPercentInRange,
  isPercentInRange,
  isProfitPercentInRange,
  markupFromPrice,
  MONEY_PATTERN,
  moneyText,
  PERCENT_PATTERN,
  percentText,
  priceFromMarkup,
  sharePercent,
  PROFIT_PERCENT_PATTERN,
  toMoney,
  weightedUnitCost,
} from "../../../src/common/utils/money.utils.js";

describe("money.utils (DEC-024)", () => {
  it("redondea medio hacia arriba solo cuando sobran decimales", () => {
    expect(moneyText("1.005")).toBe("1.01");
    expect(moneyText("14500")).toBe("14500.00");
    expect(moneyText("0.1")).toBe("0.10");
  });

  it("no pierde precisión con importes grandes", () => {
    expect(toMoney("9999999999999999.99").toFixed(2)).toBe("9999999999999999.99");
  });

  it("los textos vacíos quedan en null", () => {
    expect(moneyText(null)).toBeNull();
    expect(percentText(undefined)).toBeNull();
  });

  it("acepta solo importes y porcentajes con hasta 2 decimales", () => {
    expect(MONEY_PATTERN.test("14500")).toBe(true);
    expect(MONEY_PATTERN.test("14500.5")).toBe(true);
    expect(MONEY_PATTERN.test("-1")).toBe(false);
    expect(MONEY_PATTERN.test("1.234")).toBe(false);
    expect(MONEY_PATTERN.test("14.500")).toBe(false);
    expect(PERCENT_PATTERN.test("19")).toBe(true);
    expect(PERCENT_PATTERN.test("1000")).toBe(false);
  });

  it("el porcentaje debe estar en (0, 100]", () => {
    expect(isPercentInRange("19")).toBe(true);
    expect(isPercentInRange("100")).toBe(true);
    expect(isPercentInRange("0")).toBe(false);
    expect(isPercentInRange("100.01")).toBe(false);
  });
});

describe("descuentos de la compra (DESGLOSE_DESCUENTO_FECHA_PAGO)", () => {
  const texts = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toFixed(2)]));

  it("el descuento del producto baja la base del IVA y se redondea una vez", () => {
    expect(texts(discountedLineAmounts(3, "1000.50", "5", "19"))).toEqual({ gross: "3001.50", discount: "150.08", subtotal: "2851.42", vat: "541.77" });
  });

  it("sin descuento da los mismos importes de antes", () => {
    expect(texts(discountedLineAmounts(10, "1200", "0", "19"))).toEqual({ gross: "12000.00", discount: "0.00", subtotal: "12000.00", vat: "2280.00" });
    expect(texts(discountedLineAmounts(10, "1200", null, null))).toEqual({ gross: "12000.00", discount: "0.00", subtotal: "12000.00", vat: "0.00" });
  });

  it("el descuento va de 0 a menos de 100", () => {
    expect(isDiscountPercentInRange("0")).toBe(true);
    expect(isDiscountPercentInRange("99.99")).toBe(true);
    expect(isDiscountPercentInRange("100")).toBe(false);
  });

  it("toPesos redondea a pesos enteros, medio hacia arriba", () => {
    expect(toPesos("17799.60").toFixed(2)).toBe("17800.00");
    expect(toPesos("10.49").toFixed(2)).toBe("10.00");
    expect(toPesos("10.50").toFixed(2)).toBe("11.00");
  });
});

describe("weightedUnitCost", () => {
  it("pondera por cantidad y redondea una vez", () => {
    expect(weightedUnitCost([{ quantity: 10, unitCost: "1000" }, { quantity: 5, unitCost: "1300" }]).toFixed(2)).toBe("1100.00");
    expect(weightedUnitCost([{ quantity: 2, unitCost: "1" }, { quantity: 1, unitCost: "2" }]).toFixed(2)).toBe("1.33");
  });

  it("una anulación resta su cantidad y su importe", () => {
    expect(weightedUnitCost([{ quantity: 10, unitCost: "1000" }, { quantity: 5, unitCost: "1300" }, { quantity: -5, unitCost: "1300" }]).toFixed(2)).toBe("1000.00");
  });

  it("sin cantidad o sin costos: null", () => {
    expect(weightedUnitCost([])).toBeNull();
    expect(weightedUnitCost([{ quantity: 3, unitCost: null }])).toBeNull();
    expect(weightedUnitCost([{ quantity: 4, unitCost: "10" }, { quantity: -4, unitCost: "10" }])).toBeNull();
  });
});

describe("precio y porcentaje de ganancia (SPEC_PRECIO_GANANCIA)", () => {
  test("el precio sale del costo y el porcentaje, redondeado a peso entero", () => {
    expect(priceFromMarkup("50000.00", "20").toFixed(2)).toBe("60000.00");
    // 33.333 × 1,2 = 39.999,6 → 40.000; 0,5 sube.
    expect(priceFromMarkup("33333.00", "20").toFixed(2)).toBe("40000.00");
    expect(priceFromMarkup("1001.00", "-50").toFixed(2)).toBe("501.00");
    expect(priceFromMarkup("1000.00", "12.35").toFixed(2)).toBe("1124.00");
  });

  test("el porcentaje sale del precio con 2 decimales, también negativo", () => {
    expect(markupFromPrice("50000.00", "60000").toFixed(2)).toBe("20.00");
    expect(markupFromPrice("50000.00", "48500").toFixed(2)).toBe("-3.00");
    expect(markupFromPrice("30000.00", "40000").toFixed(2)).toBe("33.33");
  });

  test("sin costo o fuera de rango no hay porcentaje", () => {
    expect(markupFromPrice(null, "100")).toBeNull();
    expect(markupFromPrice("0.00", "100")).toBeNull();
    expect(markupFromPrice("100.00", "1000000")).toBeNull();
  });

  test("rango y formato del porcentaje de ganancia", () => {
    expect(isProfitPercentInRange("-99.99")).toBe(true);
    expect(isProfitPercentInRange("999.99")).toBe(true);
    expect(isProfitPercentInRange("-100")).toBe(false);
    expect(PROFIT_PERCENT_PATTERN.test("-3.5")).toBe(true);
    expect(PROFIT_PERCENT_PATTERN.test("1000")).toBe(false);
  });
});

describe("tablero de ventas (SPEC_TABLERO)", () => {
  it("sharePercent: parte del total a 2 decimales; sin total positivo es nulo", () => {
    expect(sharePercent("25", "200").toFixed(2)).toBe("12.50");
    expect(sharePercent("1", "3").toFixed(2)).toBe("33.33");
    expect(sharePercent("-10", "100").toFixed(2)).toBe("-10.00");
    expect(sharePercent("1", "0")).toBeNull();
    expect(sharePercent(null, "10")).toBeNull();
  });

  it("averageMoney: redondea una vez, medio hacia arriba; sin documentos es nulo", () => {
    expect(averageMoney("100", 3).toFixed(2)).toBe("33.33");
    expect(averageMoney("0.05", 2).toFixed(2)).toBe("0.03");
    expect(averageMoney("100", 0)).toBeNull();
  });
});
