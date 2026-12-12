import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/app/dashboard/dashboard.service.js");

const D = (v) => new Prisma.Decimal(v);
/** La consulta que recibió $queryRaw (plantilla con sus parámetros). */
const sqlOf = (call) => Prisma.sql(...call);

beforeEach(() => jest.resetAllMocks());

describe("getSummary", () => {
  it("consulta el periodo y el anterior, solo ventas despachadas, con parámetros", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ net_value: D("1000.00"), net_units: D("4"), sales_count: 2n, net_cost: D("600.00"), costed_value: D("1000.00") }])
      .mockResolvedValueOnce([{ net_value: null, net_units: null, sales_count: 0n, net_cost: null, costed_value: null }]);
    const result = await service.getSummary({ from: "2026-12-01", to: "2026-12-07", canSeeCost: true });
    const current = sqlOf(prismaMock.$queryRaw.mock.calls[0]);
    expect(current.values).toEqual(expect.arrayContaining(["DISPATCHED", "2026-12-01", "2026-12-07", "CREDIT_NOTE", "ISSUED"]));
    expect(current.sql).not.toContain("2026-12-01");
    expect(sqlOf(prismaMock.$queryRaw.mock.calls[1]).values).toEqual(expect.arrayContaining(["2026-11-24", "2026-11-30"]));
    expect(result.current).toMatchObject({ value: "1000.00", averageValue: "500.00", margin: "400.00", marginPercent: "40.00", variationPercent: null });
    expect(result.previous).toMatchObject({ value: "0.00", salesCount: 0, margin: null });
  });

  it("rechaza un periodo invertido sin consultar", async () => {
    await expect(service.getSummary({ from: "2026-12-07", to: "2026-12-01", canSeeCost: false })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("getRanking", () => {
  it("agrupa por la dimensión de la lista blanca y el límite va como parámetro", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 7, code: "900123456", check_digit: "1", name: "CLINICA", net_value: D("300.00"), net_units: D("3"), sales_count: 1n }])
      .mockResolvedValueOnce([{ net_value: D("300.00"), net_units: D("3") }]);
    const result = await service.getRanking({ from: "2026-01-01", to: "2026-12-31", month: "2026-11", dimension: "customer", metric: "units", prdId: 5, limit: 10, canSeeCost: false });
    const query = sqlOf(prismaMock.$queryRaw.mock.calls[0]);
    expect(query.sql).toContain("c.cus_id AS id");
    expect(query.sql).toMatch(/ORDER BY net_units DESC/);
    expect(query.values).toEqual(expect.arrayContaining(["2026-11-01", "2026-11-30", 5, 10]));
    expect(result.items).toEqual([{ id: 7, code: "900.123.456-1", name: "CLINICA", value: "300.00", units: 3, salesCount: 1 }]);
    expect(result.others).toEqual({ value: "0.00", units: 0 });
  });
});

describe("getRanking con compare", () => {
  it("trae el periodo anterior solo de los renglones mostrados y marca la tendencia", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        { id: 3, code: "A", name: "Guante", net_value: D("500.00"), net_units: D("5"), sales_count: 2n },
        { id: 4, code: "B", name: "Jeringa", net_value: D("100.00"), net_units: D("1"), sales_count: 1n },
        { id: 5, code: "C", name: "Gasa", net_value: D("80.00"), net_units: D("2"), sales_count: 1n },
      ])
      .mockResolvedValueOnce([{ net_value: D("680.00"), net_units: D("8") }])
      .mockResolvedValueOnce([
        { id: 3, net_value: D("400.00"), net_units: D("4") },
        { id: 4, net_value: D("150.00"), net_units: D("2") },
      ])
      .mockResolvedValueOnce([{ net_value: D("550.00"), net_units: D("6") }]);
    const result = await service.getRanking({ from: "2026-12-01", to: "2026-12-07", dimension: "product", metric: "value", limit: 10, compare: true, canSeeCost: false });
    const previousQuery = sqlOf(prismaMock.$queryRaw.mock.calls[2]);
    expect(previousQuery.sql).toContain("p.prd_id IN");
    expect(previousQuery.values).toEqual(expect.arrayContaining(["2026-11-24", "2026-11-30", 3, 4, 5]));
    expect(result.items.map((item) => [item.id, item.trend, item.previous.value])).toEqual([
      [3, "up", "400.00"],
      [4, "down", "150.00"],
      [5, "new", "0.00"],
    ]);
    expect(result.previous).toEqual({ from: "2026-11-24", to: "2026-11-30", value: "550.00", units: 6 });
    expect(result.variationPercent).toBe("23.64");
  });

  it("sin compare no consulta el periodo anterior", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ net_value: null, net_units: null }]);
    const result = await service.getRanking({ from: "2026-12-01", to: "2026-12-07", dimension: "customer", canSeeCost: false });
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
    expect(result.previous).toBeUndefined();
  });
});

describe("getMonthly", () => {
  it("devuelve todos los meses con el producto del mes", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ month: "2026-12", net_value: D("200.00"), net_units: D("2"), sales_count: 1n }])
      .mockResolvedValueOnce([{ month: "2026-12", prd_id: 3, prd_code: "C", prd_name: "Guante", net_value: D("200.00"), net_units: D("2") }]);
    const result = await service.getMonthly({ from: "2026-11-01", to: "2026-12-07", canSeeCost: false });
    expect(result.months.map((m) => [m.month, m.value, m.topProduct?.prdId ?? null])).toEqual([
      ["2026-11", "0.00", null],
      ["2026-12", "200.00", 3],
    ]);
  });
});

describe("paginationSales", () => {
  it("filtra ventas despachadas con el producto y suma lo neto de la página", async () => {
    prismaMock.tbl_sales.findMany.mockResolvedValue([{ sal_id: 12, sal_date: new Date("2026-11-03T00:00:00.000Z"), sal_total: D("500.00"), tbl_customers: { cus_business_name: "CLINICA" } }]);
    prismaMock.tbl_sales.count.mockResolvedValue(1);
    prismaMock.$queryRaw.mockResolvedValue([{ sal_id: 12, net_value: D("200.00"), net_units: D("2") }]);
    const page = await service.paginationSales({ from: "2026-01-01", to: "2026-12-31", month: "2026-11", prdId: 3, first: 0, rows: 10 });
    const { where } = prismaMock.tbl_sales.findMany.mock.calls[0][0];
    expect(where).toMatchObject({ sal_state: "DISPATCHED", tbl_sale_lines: { some: { prd_id: 3 } } });
    expect(where.sal_date.gte.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(page.results).toEqual([{ salId: 12, number: "V-000012", date: "2026-11-03", customerName: "CLINICA", total: "500.00", value: "200.00", units: 2 }]);
  });
});

describe("paginationInactiveCustomers", () => {
  it("clientes con ventas y ninguna desde el corte, con la última venta y los días", async () => {
    prismaMock.tbl_customers.findMany.mockResolvedValue([{ cus_id: 4, cus_business_name: "DROGUERIA", cus_document_number: "123", cus_check_digit: null }]);
    prismaMock.tbl_customers.count.mockResolvedValue(1);
    prismaMock.tbl_sales.groupBy.mockResolvedValue([{ cus_id: 4, _max: { sal_date: new Date("2026-09-01T00:00:00.000Z") }, _count: { _all: 5 } }]);
    const page = await service.paginationInactiveCustomers({ days: 60, first: 0, rows: 10, today: "2026-12-07" });
    const { where } = prismaMock.tbl_customers.findMany.mock.calls[0][0];
    expect(where.tbl_sales.none.sal_date.gte.toISOString()).toBe("2026-10-09T00:00:00.000Z");
    expect(where.tbl_sales.some).toMatchObject({ sal_state: "DISPATCHED" });
    expect(page.results).toEqual([{ cusId: 4, name: "DROGUERIA", document: "123", lastSaleDate: "2026-09-01", daysWithoutSale: 97, salesCount: 5 }]);
  });
});
