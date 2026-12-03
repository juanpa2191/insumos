import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/inventory/stock/stock.service.js");

const day = (text) => new Date(`${text}T00:00:00.000Z`);
const product = (code, ptyId = 2, catId = 1) => ({
  prd_code: code,
  prd_name: `PRODUCTO ${code}`,
  pty_id: ptyId,
  cat_id: catId,
  prd_tracks_lot: true,
  prd_cold_chain: false,
  tbl_categories: { cat_name: `CATEGORÍA ${catId}` },
  sale_unit_presentation: { prs_name: "UNIDAD" },
});

const today = new Date().toISOString().slice(0, 10);
const lots = [
  { lot_id: 1, lot_number: "A", lot_expiry_date: day("2000-01-01"), prd_id: 7, tbl_products: product("35") },
  { lot_id: 2, lot_number: "B", lot_expiry_date: day(service.addMonthsText(today, 1)), prd_id: 7, tbl_products: product("35") },
  { lot_id: 3, lot_number: null, lot_expiry_date: null, prd_id: 8, tbl_products: product("EQ-1", 3, 2) },
  { lot_id: 4, lot_number: "D", lot_expiry_date: day("2099-12-31"), prd_id: 9, tbl_products: product("40") },
];

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_inventory_lots.findMany.mockResolvedValue(lots);
  prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([
    { lot_id: 1, _sum: { mov_quantity: 5 } },
    { lot_id: 2, _sum: { mov_quantity: 3 } },
    { lot_id: 3, _sum: { mov_quantity: 1 } },
    { lot_id: 4, _sum: { mov_quantity: 0 } },
  ]);
  prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([{ lot_id: 1, mov_unit_cost: new Prisma.Decimal("1200") }]);
  prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_value: "6" });
});

describe("stock.service", () => {
  it("con existencia: su aviso de vencimiento, ordenados por vencimiento", async () => {
    const result = await service.paginationStock({ stock: "IN" });
    expect(result.total).toBe(3);
    expect(result.units).toBe(9);
    expect(result.results.map((r) => [r.lotId, r.expiryState])).toEqual([
      [1, "EXPIRED"],
      [2, "EXPIRING"],
      [3, "NO_EXPIRY"],
    ]);
    expect(result.results[0]).toMatchObject({ quantity: 5, lastUnitCost: "1200.00", typeName: "Medicamento" });
  });

  it("filtra por vencimiento y muestra los agotados con stock OUT", async () => {
    expect((await service.paginationStock({ expiry: "EXPIRED" })).results.map((r) => r.lotId)).toEqual([1]);
    expect((await service.paginationStock({ stock: "OUT" })).results.map((r) => r.lotId)).toEqual([4]);
    expect((await service.paginationStock({})).total).toBe(4);
  });

  it("los desplegables cuentan con los demás filtros (DEC-040)", async () => {
    const options = await service.getStockFilterOptions({ ptyId: 3, stock: "IN" });
    expect(options.ptyId).toEqual([
      { value: 3, label: "Equipo médico", count: 1 },
      { value: 2, label: "Medicamento", count: 2 },
    ]);
    expect(options.expiry).toEqual([{ value: "NO_EXPIRY", label: "Sin vencimiento", count: 1 }]);
  });

  it("bajo el mínimo compara la existencia TOTAL del producto (todos sus lotes) con su mínimo", async () => {
    const withMin = (row, min) => ({ ...row, tbl_products: { ...row.tbl_products, prd_min_stock: min } });
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([withMin(lots[0], 8), withMin(lots[1], 8), withMin(lots[2], 0), lots[3]]);
    const low = await service.paginationStock({ level: "LOW" });
    expect(low.results.map((r) => [r.lotId, r.productStock, r.minStock])).toEqual([
      [1, 8, 8],
      [2, 8, 8],
    ]);
    expect((await service.paginationStock({ level: "OK" })).results.map((r) => r.lotId)).toEqual([3]);
    const options = await service.getStockFilterOptions({});
    expect(options.level).toEqual(
      expect.arrayContaining([
        { value: "LOW", label: "Bajo el mínimo", count: 2 },
        { value: "OK", label: "Sobre el mínimo", count: 1 },
      ])
    );
  });

  it("el kardex lleva el saldo después de cada movimiento, del más reciente al más viejo", async () => {
    prismaMock.tbl_inventory_lots.findUnique.mockResolvedValue(lots[0]);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([
      { mov_id: 1, mov_type: "PURCHASE", mov_quantity: 10, mov_unit_cost: new Prisma.Decimal("1200"), pur_id: 4, tbl_purchases: { pur_invoice_number: "FV-1", tbl_suppliers: { sup_business_name: "P" } } },
      { mov_id: 2, mov_type: "PURCHASE_CANCEL", mov_quantity: -10, mov_unit_cost: null, pur_id: 4, tbl_purchases: { pur_invoice_number: "FV-1" } },
    ]);
    const kardex = await service.getLotMovements(1);
    expect(kardex.quantity).toBe(0);
    expect(kardex.movements.map((m) => [m.typeName, m.balance])).toEqual([
      ["Anulación de compra", 0],
      ["Compra", 10],
    ]);
    expect(kardex.movements[1].document).toBe("C-000004 · FV-1");
  });

  it("una salida por venta muestra la venta y el cliente (trazabilidad del lote)", async () => {
    prismaMock.tbl_inventory_lots.findUnique.mockResolvedValue(lots[0]);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([
      { mov_id: 1, mov_type: "PURCHASE", mov_quantity: 10, mov_unit_cost: new Prisma.Decimal("1200"), pur_id: 4, tbl_purchases: { pur_invoice_number: "FV-1" } },
      { mov_id: 2, mov_type: "SALE", mov_quantity: -3, mov_unit_cost: new Prisma.Decimal("1200"), pur_id: null, sal_id: 12, tbl_sales: { tbl_customers: { cus_business_name: "CLÍNICA VET" } } },
    ]);
    const kardex = await service.getLotMovements(1);
    expect(kardex.quantity).toBe(7);
    expect(kardex.movements[0]).toMatchObject({ typeName: "Venta", balance: 7, document: "V-000012", customerName: "CLÍNICA VET", salId: 12 });
  });

  it("una devolución por nota crédito muestra la nota y el cliente (DESGLOSE_COBRO_ETAPA2, N15)", async () => {
    prismaMock.tbl_inventory_lots.findUnique.mockResolvedValue(lots[0]);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([
      { mov_id: 1, mov_type: "SALE", mov_quantity: -3, mov_unit_cost: new Prisma.Decimal("1200"), sal_id: 12, tbl_sales: { tbl_customers: { cus_business_name: "CLÍNICA VET" } } },
      { mov_id: 2, mov_type: "RETURN", mov_quantity: 2, mov_unit_cost: new Prisma.Decimal("1200"), bdo_id: 9, tbl_billing_documents: { bdo_type: "CREDIT_NOTE", bdo_number: 3, bdo_customer_snapshot: { businessName: "CLÍNICA VET" } } },
    ]);
    const kardex = await service.getLotMovements(1);
    expect(kardex.movements[0]).toMatchObject({ typeName: "Devolución (nota crédito)", balance: -1, document: "NC-3", customerName: "CLÍNICA VET", bdoId: 9 });
  });
});
