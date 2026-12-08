import { Prisma } from "@prisma/client";
import {
  amountsOf,
  daysBetween,
  METRICS,
  monthBounds,
  monthlySeries,
  monthsBetween,
  previousPeriod,
  rankingOf,
  resolvePeriod,
  summaryOf,
  topProductByMonth,
} from "../../../../src/modules/app/dashboard/dashboardTerms.js";

const D = (v) => new Prisma.Decimal(v);

describe("periodo (SPEC_TABLERO, decisión 5)", () => {
  it("valida el orden y el tope de dos años", () => {
    expect(resolvePeriod({ from: "2026-01-01", to: "2026-12-31" })).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(() => resolvePeriod({ from: "2026-12-02", to: "2026-12-01" })).toThrow("La fecha final no puede ser anterior a la inicial.");
    expect(() => resolvePeriod({ from: "2024-01-01", to: "2026-01-02" })).toThrow("El periodo puede ser de hasta 2 años.");
    expect(resolvePeriod({ from: "2025-01-01", to: "2026-12-31" })).toEqual({ from: "2025-01-01", to: "2026-12-31" });
  });

  it("el mes recorta el periodo; fuera del periodo es 400", () => {
    expect(resolvePeriod({ from: "2026-01-15", to: "2026-12-07", month: "2026-01" })).toEqual({ from: "2026-01-15", to: "2026-01-31" });
    expect(resolvePeriod({ from: "2026-01-15", to: "2026-12-07", month: "2026-12" })).toEqual({ from: "2026-12-01", to: "2026-12-07" });
    expect(() => resolvePeriod({ from: "2026-01-15", to: "2026-12-07", month: "2025-12" })).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  it("mes, periodo anterior y meses del periodo", () => {
    expect(monthBounds("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(previousPeriod({ from: "2026-12-01", to: "2026-12-07" })).toEqual({ from: "2026-11-24", to: "2026-11-30" });
    expect(daysBetween("2026-11-30", "2026-12-07")).toBe(7);
    expect(monthsBetween("2025-11-15", "2026-02-01")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthsBetween("2026-03-01", "2026-03-31")).toEqual(["2026-03"]);
  });
});

describe("cifras netas (decisiones 2 y 4)", () => {
  const row = { net_value: D("1000.00"), net_units: D("7"), sales_count: 3n, net_cost: D("600.00"), costed_value: D("800.00") };

  it("sin permiso de costo no trae margen", () => {
    expect(amountsOf(row, false)).toEqual({ value: "1000.00", units: 7, salesCount: 3 });
  });

  it("con permiso, el margen es sobre las líneas con costo", () => {
    expect(amountsOf(row, true)).toEqual({ value: "1000.00", units: 7, salesCount: 3, margin: "200.00", marginPercent: "25.00" });
  });

  it("sin líneas con costo el margen es nulo; sin fila, todo en cero", () => {
    expect(amountsOf({ ...row, net_cost: null, costed_value: D("0") }, true)).toMatchObject({ margin: null, marginPercent: null });
    expect(amountsOf(undefined, false)).toEqual({ value: "0.00", units: 0, salesCount: 0 });
  });

  it("resumen: promedio por venta y variación frente al periodo anterior", () => {
    const summary = summaryOf({
      current: { from: "2026-12-01", to: "2026-12-07" },
      previous: { from: "2026-11-24", to: "2026-11-30" },
      currentRow: { net_value: D("1000.00"), net_units: D("4"), sales_count: 3n },
      previousRow: { net_value: D("800.00"), net_units: D("2"), sales_count: 1n },
      canSeeCost: false,
    });
    expect(summary.current).toMatchObject({ value: "1000.00", averageValue: "333.33", variationPercent: "25.00" });
    expect(summary.previous).toMatchObject({ value: "800.00", averageValue: "800.00" });
    expect(summary.canSeeCost).toBe(false);
  });
});

describe("producto del mes y ranking", () => {
  const rows = [
    { month: "2026-11", prd_id: 2, prd_code: "B", prd_name: "Gasa", net_value: D("500.00"), net_units: D("50") },
    { month: "2026-11", prd_id: 1, prd_code: "A", prd_name: "Jeringa", net_value: D("900.00"), net_units: D("3") },
    { month: "2026-12", prd_id: 3, prd_code: "C", prd_name: "Guante", net_value: D("0.00"), net_units: D("0") },
    { month: "2026-12", prd_id: 4, prd_code: "D", prd_name: "Suero", net_value: D("100.00"), net_units: D("1") },
    { month: "2026-12", prd_id: 1, prd_code: "A", prd_name: "Jeringa", net_value: D("100.00"), net_units: D("1") },
  ];

  it("gana por la métrica; empate, el de menor id; sin venta neta no gana", () => {
    const byValue = topProductByMonth(rows, METRICS.VALUE);
    expect(byValue.get("2026-11")).toMatchObject({ prdId: 1, value: "900.00" });
    expect(byValue.get("2026-12")).toMatchObject({ prdId: 1 });
    expect(topProductByMonth(rows, METRICS.UNITS).get("2026-11")).toMatchObject({ prdId: 2, units: 50 });
    expect(topProductByMonth([rows[2]], METRICS.VALUE).size).toBe(0);
  });

  it("la serie tiene todos los meses, en cero si no hubo ventas", () => {
    const series = monthlySeries({ months: ["2026-10", "2026-11"], rows: [{ month: "2026-11", net_value: D("1400.00"), net_units: D("53"), sales_count: 2n }], tops: topProductByMonth(rows, METRICS.VALUE), canSeeCost: false });
    expect(series).toEqual([
      { month: "2026-10", value: "0.00", units: 0, salesCount: 0, topProduct: null },
      { month: "2026-11", value: "1400.00", units: 53, salesCount: 2, topProduct: expect.objectContaining({ prdId: 1 }) },
    ]);
  });

  it("ranking: total del filtro y lo que queda en otros", () => {
    const ranking = rankingOf({
      rows: [{ id: 1, code: "A", name: "Jeringa", net_value: D("900.00"), net_units: D("3"), sales_count: 1n }],
      totalRow: { net_value: D("1500.00"), net_units: D("10") },
      canSeeCost: false,
    });
    expect(ranking.items).toEqual([{ id: 1, code: "A", name: "Jeringa", value: "900.00", units: 3, salesCount: 1 }]);
    expect(ranking.total).toEqual({ value: "1500.00", units: 10 });
    expect(ranking.others).toEqual({ value: "600.00", units: 7 });
  });
});
