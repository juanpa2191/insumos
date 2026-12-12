// Tablero en pestañas (docs/specs/DESGLOSE_TABLERO_TABS.md): ventas por día, venta y compra más
// grandes, cuentas de cobro emitidas y compras por día de confirmación.
import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const sales = await import("../../../../src/modules/app/dashboard/dashboard.service.js");
const purchases = await import("../../../../src/modules/app/dashboard/dashboardPurchases.service.js");
const billing = await import("../../../../src/modules/app/dashboard/dashboardBilling.service.js");
const { dailySeries, daysOf } = await import("../../../../src/modules/app/dashboard/dashboardTerms.js");

const D = (v) => new Prisma.Decimal(v);
const sqlOf = (call) => Prisma.sql(...call);

beforeEach(() => jest.resetAllMocks());

describe("serie diaria", () => {
  it("daysOf da todos los días del periodo, cruzando meses", () => {
    expect(daysOf("2026-11-29", "2026-12-02")).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
  });

  it("un día sin ventas va en cero", () => {
    const rows = [{ day: "2026-12-02", sales_count: 2n, net_value: D("150.50"), net_units: D("3") }];
    expect(dailySeries({ days: ["2026-12-01", "2026-12-02"], rows })).toEqual([
      { date: "2026-12-01", salesCount: 0, value: "0.00", units: 0 },
      { date: "2026-12-02", salesCount: 2, value: "150.50", units: 3 },
    ]);
  });
});

describe("getGeneral", () => {
  it("devuelve la serie de cada día y la venta más grande, con parámetros", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ day: "2026-12-02", sales_count: 1n, net_value: D("900.00"), net_units: D("9") }])
      .mockResolvedValueOnce([{ sal_id: 12, day: "2026-12-02", customer_name: "CLINICA", net_value: D("900.00") }]);
    const result = await sales.getGeneral({ from: "2026-12-01", to: "2026-12-03" });
    const daily = sqlOf(prismaMock.$queryRaw.mock.calls[0]);
    expect(daily.sql).toContain("GROUP BY day");
    expect(daily.values).toEqual(expect.arrayContaining(["DISPATCHED", "2026-12-01", "2026-12-03"]));
    expect(sqlOf(prismaMock.$queryRaw.mock.calls[1]).sql).toMatch(/ORDER BY net_value DESC/);
    expect(result.days.map((d) => [d.date, d.salesCount])).toEqual([
      ["2026-12-01", 0],
      ["2026-12-02", 1],
      ["2026-12-03", 0],
    ]);
    expect(result.largestSale).toMatchObject({ salId: 12, date: "2026-12-02", customerName: "CLINICA", value: "900.00" });
  });

  it("sin ventas no hay venta más grande", async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const result = await sales.getGeneral({ from: "2026-12-01", to: "2026-12-01" });
    expect(result.largestSale).toBeNull();
    expect(result.days).toHaveLength(1);
  });

  it("rechaza un periodo invertido sin consultar", async () => {
    await expect(sales.getGeneral({ from: "2026-12-07", to: "2026-12-01" })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("getPurchasesSummary", () => {
  it("cuenta las compras confirmadas por día de confirmación y trae la más grande", async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ net_value: D("1000.00"), net_units: D("10"), purchases_count: 3n }])
      .mockResolvedValueOnce([{ pur_id: 7, pur_invoice_number: "FEM-55", pur_subtotal: D("600.00"), day: "2026-12-05", supplier_name: "PROV" }]);
    const result = await purchases.getPurchasesSummary({ from: "2026-12-01", to: "2026-12-07" });
    const query = sqlOf(prismaMock.$queryRaw.mock.calls[1]);
    expect(query.sql).toContain("DATE(pu.pur_confirmed_at) BETWEEN");
    expect(query.sql).toMatch(/ORDER BY pu.pur_subtotal DESC/);
    expect(result).toMatchObject({ purchasesCount: 3, value: "1000.00" });
    expect(result.largestPurchase).toMatchObject({ purId: 7, invoiceNumber: "FEM-55", supplierName: "PROV", date: "2026-12-05", subtotal: "600.00" });
  });

  it("pagination_purchases filtra por el día completo de confirmación", async () => {
    prismaMock.tbl_purchases.findMany.mockResolvedValue([]);
    prismaMock.tbl_purchases.count.mockResolvedValue(0);
    await purchases.paginationPurchases({ from: "2026-12-01", to: "2026-12-07", first: 0, rows: 10 });
    const { where, orderBy } = prismaMock.tbl_purchases.findMany.mock.calls[0][0];
    expect(where.pur_confirmed_at).toEqual({ gte: new Date("2026-12-01T00:00:00.000Z"), lte: new Date("2026-12-07T23:59:59.999Z") });
    expect(orderBy[0]).toEqual({ pur_confirmed_at: "desc" });
  });
});

describe("getBillingSummary", () => {
  it("cuenta solo cuentas de cobro emitidas, no eliminadas, por fecha de emisión", async () => {
    prismaMock.tbl_billing_documents.count.mockResolvedValue(4);
    const result = await billing.getBillingSummary({ from: "2026-12-01", to: "2026-12-07" });
    expect(prismaMock.tbl_billing_documents.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ bdo_type: "CHARGE_ACCOUNT", bdo_state: "ISSUED", sta_id: { not: expect.any(Number) } }),
    });
    expect(result.issuedCount).toBe(4);
  });
});
