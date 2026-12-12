import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const history = await import("../../../../src/modules/admin/products/productPriceHistory.js");
const { variationPercent } = await import("../../../../src/common/utils/money.utils.js");

const D = (v) => new Prisma.Decimal(v);
const day = (text) => new Date(`${text}T00:00:00.000Z`);
const line = (purId, date, quantity, cost, prdId = 35) => ({
  prd_id: prdId,
  pur_id: purId,
  pul_quantity: quantity,
  pul_net_unit_cost: D(cost),
  tbl_purchases: { pur_invoice_date: day(date), pur_invoice_number: `FV-${purId}`, tbl_suppliers: { sup_business_name: "PROVEEDOR" } },
});
const product = (extra = {}) => ({ prd_id: 35, prd_code: "35", prd_name: "N-ACETILCISTEINA", prd_sale_price: D("48500"), prd_profit_percent: null, sta_id: 1, ...extra });

beforeEach(() => jest.clearAllMocks());

describe("variationPercent", () => {
  it("sube, baja, y sin anterior es nulo", () => {
    expect(variationPercent("48500", "50000").toFixed(2)).toBe("3.09");
    expect(variationPercent("50000", "45000").toFixed(2)).toBe("-10.00");
    expect(variationPercent(null, "1")).toBeNull();
    expect(variationPercent("0", "1")).toBeNull();
  });
});

describe("purchasePoints", () => {
  it("una compra con dos lotes es un punto ponderado; la variación es frente a la compra anterior", () => {
    const points = history.purchasePoints([line(2, "2026-11-01", 1, "40000"), line(3, "2026-12-01", 1, "50000"), line(3, "2026-12-01", 3, "54000")]);
    expect(points.map((p) => [p.number, p.quantity, p.unitCost, p.variationPercent])).toEqual([
      ["C-000003", 4, "53000.00", "32.50"],
      ["C-000002", 1, "40000.00", null],
    ]);
  });
});

describe("getPriceHistory", () => {
  it("solo consulta compras confirmadas y da el origen de cada cambio de precio", async () => {
    prismaMock.tbl_products.findFirst.mockResolvedValue(product());
    prismaMock.tbl_purchase_lines.findMany.mockResolvedValue([line(4, "2026-12-02", 2, "50000")]);
    prismaMock.tbl_audit_log.findMany
      .mockResolvedValueOnce([
        { aud_operation_id: "op-2", aud_operation: "ACTUALIZAR", aud_field: "prd_sale_price", aud_old_value: "60000.00", aud_new_value: "55000.00", aud_create_at: day("2026-12-02"), tbl_users: { use_name: "Ana", use_lastname: "Ruiz" } },
        { aud_operation_id: "op-1", aud_operation: "ACTUALIZAR", aud_field: "prd_sale_price", aud_old_value: "48500.00", aud_new_value: "60000.00", aud_create_at: day("2026-12-01"), tbl_users: null },
        { aud_operation_id: "op-1", aud_operation: "ACTUALIZAR", aud_field: "prd_profit_percent", aud_old_value: null, aud_new_value: "20.00", aud_create_at: day("2026-12-01"), tbl_users: null },
      ])
      .mockResolvedValueOnce([
        { aud_operation_id: "op-1", aud_entity: "COMPRA", aud_record_id: "4" },
        { aud_operation_id: "op-2", aud_entity: "VENTA", aud_record_id: "3" },
      ]);
    const result = await history.getPriceHistory(35);
    expect(prismaMock.tbl_purchase_lines.findMany.mock.calls[0][0].where.tbl_purchases).toMatchObject({ pur_state: "CONFIRMED" });
    expect(result.product).toMatchObject({ salePrice: "48500.00", lastCost: "50000.00", marginPercent: "-3.00" });
    expect(result.salePrices).toEqual([
      expect.objectContaining({ newPrice: "55000.00", variationPercent: "-8.33", source: "Venta V-000003", userName: "Ana Ruiz" }),
      expect.objectContaining({ oldPrice: "48500.00", newPrice: "60000.00", newPercent: "20.00", source: "Compra C-000004" }),
    ]);
  });

  it("producto eliminado o inexistente: 404", async () => {
    prismaMock.tbl_products.findFirst.mockResolvedValue(null);
    await expect(history.getPriceHistory(99)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("paginationPriceChanges", () => {
  beforeEach(() => {
    prismaMock.tbl_purchase_lines.findMany.mockResolvedValue([
      line(1, "2026-11-01", 1, "48500"),
      line(2, "2026-12-01", 1, "50000"),
      line(3, "2026-11-15", 1, "1000", 7),
      line(5, "2026-12-02", 1, "900", 7),
      line(6, "2026-10-01", 1, "300", 9),
    ]);
    prismaMock.tbl_products.findMany.mockResolvedValue([
      product(),
      product({ prd_id: 7, prd_code: "7", prd_name: "GASA", prd_sale_price: D("1200") }),
      product({ prd_id: 9, prd_code: "9", prd_name: "JERINGA", prd_sale_price: D("500") }),
    ]);
  });

  it("la última compra primero, con la variación y la tendencia", async () => {
    const result = await history.paginationPriceChanges({ first: 0, rows: 10 });
    expect(result.total).toBe(3);
    expect(result.results.map((r) => [r.code, r.lastCost, r.previousCost, r.variationPercent, r.trend])).toEqual([
      ["7", "900.00", "1000.00", "-10.00", "DOWN"],
      ["35", "50000.00", "48500.00", "3.09", "UP"],
      ["9", "300.00", null, null, "SAME"],
    ]);
  });

  it("filtra por tendencia y pagina", async () => {
    const up = await history.paginationPriceChanges({ first: 0, rows: 10, trend: "UP" });
    expect(up.results.map((r) => r.code)).toEqual(["35"]);
    const second = await history.paginationPriceChanges({ first: 1, rows: 1 });
    expect(second).toMatchObject({ total: 3, page: 2, totalPages: 3 });
    expect(second.results.map((r) => r.code)).toEqual(["35"]);
  });
});
