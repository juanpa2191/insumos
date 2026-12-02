import { amountInWords, integerWords } from "../../../src/common/utils/numberToWords.js";

describe("numberToWords", () => {
  it.each([
    [0, "CERO"],
    [1, "UN"],
    [15, "QUINCE"],
    [16, "DIECISÉIS"],
    [21, "VEINTIUN"],
    [22, "VEINTIDÓS"],
    [31, "TREINTA Y UN"],
    [100, "CIEN"],
    [101, "CIENTO UN"],
    [500, "QUINIENTOS"],
    [999, "NOVECIENTOS NOVENTA Y NUEVE"],
    [1000, "MIL"],
    [1100, "MIL CIEN"],
    [21000, "VEINTIUN MIL"],
    [100000, "CIEN MIL"],
    [434100, "CUATROCIENTOS TREINTA Y CUATRO MIL CIEN"],
    [1000000, "UN MILLÓN"],
    [2500000, "DOS MILLONES QUINIENTOS MIL"],
    [1001001, "UN MILLÓN MIL UN"],
    [999999999999, "NOVECIENTOS NOVENTA Y NUEVE MIL NOVECIENTOS NOVENTA Y NUEVE MILLONES NOVECIENTOS NOVENTA Y NUEVE MIL NOVECIENTOS NOVENTA Y NUEVE"],
  ])("%p → %p", (n, words) => {
    expect(integerWords(n)).toBe(words);
  });

  it("el total de la cuenta de cobro de muestra", () => {
    expect(amountInWords("434100.00")).toBe("CUATROCIENTOS TREINTA Y CUATRO MIL CIEN PESOS M/CTE");
  });

  it("un peso, millones exactos y centavos", () => {
    expect(amountInWords("1.00")).toBe("UN PESO M/CTE");
    expect(amountInWords("3000000")).toBe("TRES MILLONES DE PESOS M/CTE");
    expect(amountInWords("1000000.00")).toBe("UN MILLÓN DE PESOS M/CTE");
    expect(amountInWords("20000.5")).toBe("VEINTE MIL PESOS CON 50/100 M/CTE");
  });

  it("rechaza lo que no es un importe", () => {
    expect(() => amountInWords("-5")).toThrow(RangeError);
    expect(() => amountInWords("abc")).toThrow(RangeError);
    expect(() => integerWords(1.5)).toThrow(RangeError);
  });
});
