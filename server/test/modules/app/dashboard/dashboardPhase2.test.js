// Fase 2 del tablero (SPEC_TABLERO, decisiones 12–23): grupos, devoluciones, inventario y compras.
import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const getSettingValue = jest.fn();
jest.unstable_mockModule("../../../../src/modules/app/settings/settings.service.js", () => ({ getSettingValue }));
const sales = await import("../../../../src/modules/app/dashboard/dashboard.service.js");
const returns = await import("../../../../src/modules/app/dashboard/dashboardReturns.service.js");
const inventory = await import("../../../../src/modules/app/dashboard/dashboardInventory.service.js");
const purchases = await import("../../../../src/modules/app/dashboard/dashboardPurchases.service.js");
const { expiryBucket, lotValue } = await import("../../../../src/modules/app/dashboard/dashboardTerms.js");

const D = (v) => new Prisma.Decimal(v);
const sqlOf = (call) => Prisma.sql(...call);

beforeEach(() => {
  jest.resetAllMocks();
  getSettingValue.mockResolvedValue("6");
});

describe("reglas de inventario", () => {
  it("tramo de vencimiento frente a hoy (decisión 18)", () => {
    const today = "2026-12-07";
    expect(expiryBucket(null, today)).toBe("NO_EXPIRY");
    expect(expiryBucket("2026-12-06", today)).toBe("EXPIRED");
    expect(expiryBucket("2026-12-07", today)).toBe("D30");
    expect(expiryBucket("2027-01-06", today)).toBe("D30");
    expect(expiryBucket("2027-01-07", today)).toBe("D90");
    expect(expiryBucket("2027-06-05", today)).toBe("D180");
    expect(expiryBucket("2027-06-06", today)).toBe("LATER");
  });

  it("valor del lote: costo × cantidad exacto, null sin costo (decisión 17)", () => {
    expect(lotValue(D("3965.33"), 3).toFixed(2)).toBe("11895.99");
    expect(lotValue(null, 3)).toBeNull();
  });
});

describe("ventas por grupo (decisiones 13–15)", () => {
  it("agrupa por marca del lote o del producto; el grupo sin dato se nombra y no trae id", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: null, code: null, name: null, net_value: D("100.00"), net_units: D("2"), sales_count: 1n }])
      .mockResolvedValueOnce([{ net_value: D("100.00"), net_units: D("2") }]);
    const result = await sales.getRanking({ from: "2026-01-01", to: "2026-12-07", dimension: "brand", metric: "value", munId: 5001, canSeeCost: false });
    const query = sqlOf(prismaMock.$queryRaw.mock.calls[0]);
    expect(query.sql).toContain("COALESCE(lt.bra_id, p.bra_id)");
    expect(query.sql).toContain("b.bra_id AS id");
    expect(query.sql).toMatch(/AND a\.mun_id = \?/);
    expect(query.values).toContain(5001);
    expect(result.items[0]).toMatchObject({ id: null, name: "Sin marca", value: "100.00" });
  });

  it("las ventas de un grupo se limitan a las que tienen líneas del grupo", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ sal_id: 9 }]).mockResolvedValueOnce([{ sal_id: 9, net_value: D("50.00"), net_units: D("1") }]);
    prismaMock.tbl_sales.findMany.mockResolvedValue([{ sal_id: 9, sal_date: new Date("2026-12-01T00:00:00Z"), sal_total: D("80.00"), tbl_customers: { cus_business_name: "X" } }]);
    prismaMock.tbl_sales.count.mockResolvedValue(1);
    const page = await sales.paginationSales({ from: "2026-01-01", to: "2026-12-07", catId: 4, first: 0, rows: 10 });
    expect(prismaMock.tbl_sales.findMany.mock.calls[0][0].where.sal_id).toEqual({ in: [9] });
    expect(sqlOf(prismaMock.$queryRaw.mock.calls[0]).values).toContain(4);
    expect(page.results[0]).toMatchObject({ value: "50.00", units: 1, total: "80.00" });
  });
});

describe("devoluciones (decisión 16)", () => {
  it("solo notas crédito emitidas, líneas con venta, por fecha de emisión", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ net_value: D("30.00"), net_units: D("3"), notes_count: 2n }]);
    const result = await returns.getReturnsSummary({ from: "2026-11-01", to: "2026-11-30" });
    const query = sqlOf(prismaMock.$queryRaw.mock.calls[0]);
    expect(query.sql).toContain("bl.sll_id IS NOT NULL");
    expect(query.sql).toContain("d.bdo_issue_date BETWEEN");
    expect(query.values).toEqual(expect.arrayContaining(["CREDIT_NOTE", "ISSUED", "2026-11-01", "2026-11-30"]));
    expect(result).toMatchObject({ value: "30.00", units: 3, notesCount: 2 });
  });

  it("ranking por motivo: sin motivo se nombra", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: null, code: null, name: null, net_value: D("10.00"), net_units: D("1"), notes_count: 1n }])
      .mockResolvedValueOnce([{ net_value: D("25.00"), net_units: D("4"), notes_count: 2n }]);
    const result = await returns.getReturnsRanking({ from: "2026-11-01", to: "2026-11-30", dimension: "reason" });
    expect(sqlOf(prismaMock.$queryRaw.mock.calls[0]).sql).toContain("tr.trr_name AS name");
    expect(result.items[0]).toMatchObject({ name: "Sin motivo", notesCount: 1 });
    expect(result.others).toEqual({ value: "15.00", units: 3 });
  });
});

describe("inventario (decisiones 17–20)", () => {
  const lotRows = [
    { lot_id: 1, prd_id: 10, lot_number: "A", lot_expiry_date: new Date("2026-12-01T00:00:00Z"), prd_code: "P1", prd_name: "Uno", quantity: D("2") },
    { lot_id: 2, prd_id: 10, lot_number: "B", lot_expiry_date: new Date("2028-01-01T00:00:00Z"), prd_code: "P1", prd_name: "Uno", quantity: D("5") },
    { lot_id: 3, prd_id: 20, lot_number: null, lot_expiry_date: null, prd_code: "P2", prd_name: "Dos", quantity: D("4") },
  ];
  const entries = [
    { lot_id: 1, mov_quantity: 2, mov_unit_cost: D("100.00") },
    { lot_id: 2, mov_quantity: 5, mov_unit_cost: D("10.00") },
  ];

  it("valor al costo promedio, riesgo por el parámetro y tramos", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce(lotRows).mockResolvedValueOnce([{ total: 1n }]);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue(entries);
    const result = await inventory.getInventorySummary({ today: "2026-12-07" });
    expect(result).toMatchObject({ value: "250.00", units: 11, uncostedUnits: 4, riskValue: "200.00", riskUnits: 2, belowMinimum: 1, warningMonths: 6 });
    expect(result.buckets.find((b) => b.key === "EXPIRED")).toMatchObject({ lots: 1, units: 2, value: "200.00" });
    expect(result.buckets.find((b) => b.key === "NO_EXPIRY")).toMatchObject({ lots: 1, units: 4, value: "0.00" });
  });

  it("sin movimiento: excluye lo vendido después del corte y ordena por valor detenido", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce(lotRows).mockResolvedValueOnce([{ prd_id: 20, last_date: new Date("2026-12-01T00:00:00Z") }]);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue(entries);
    const page = await inventory.paginationIdleProducts({ days: 30, first: 0, rows: 10, today: "2026-12-07" });
    expect(page.total).toBe(1);
    expect(page.results[0]).toMatchObject({ prdId: 10, quantity: 7, value: "250.00", lastSaleDate: null, daysWithoutSale: null });
  });

  it("lotes de un tramo con los días que faltan", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce(lotRows);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue(entries);
    const page = await inventory.paginationExpiryLots({ bucket: "EXPIRED", first: 0, rows: 10, today: "2026-12-07" });
    expect(page.results).toEqual([expect.objectContaining({ lotId: 1, daysToExpiry: -6, unitCost: "100.00", value: "200.00" })]);
  });
});

describe("compras por proveedor (decisión 21)", () => {
  it("compras confirmadas por día de confirmación, sin IVA, con otros", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 5, code: "900123456", check_digit: "1", name: "PROV", net_value: D("70.00"), net_units: D("7"), purchases_count: 2n }])
      .mockResolvedValueOnce([{ net_value: D("100.00"), net_units: D("10"), purchases_count: 3n }]);
    const result = await purchases.getPurchasesRanking({ from: "2026-01-01", to: "2026-12-07", metric: "units", limit: 5 });
    const query = sqlOf(prismaMock.$queryRaw.mock.calls[0]);
    expect(query.sql).toContain("DATE(pu.pur_confirmed_at) BETWEEN");
    expect(query.sql).not.toContain("pur_invoice_date");
    expect(query.sql).toMatch(/ORDER BY net_units DESC/);
    expect(query.values).toEqual(expect.arrayContaining(["CONFIRMED", "2026-01-01", "2026-12-07", 5]));
    expect(result.items[0]).toMatchObject({ code: "900.123.456-1", value: "70.00", units: 7, purchasesCount: 2 });
    expect(result.others).toEqual({ value: "30.00", units: 3 });
  });
});
