import { isPercentInRange, MONEY_PATTERN, moneyText, PERCENT_PATTERN, percentText, toMoney } from "../../../src/common/utils/money.utils.js";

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
