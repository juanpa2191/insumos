import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const { lotUnitCosts, obtainLot, removeStock, returnStock } = await import("../../../../src/modules/inventory/stock/stockLedger.js");

const tx = createPrismaMock();
const ctx = { useId: 1, ip: "::1", operationId: "op" };
const D = (value) => new Prisma.Decimal(value);

const stockIs = (pairs) =>
  tx.tbl_inventory_movements.groupBy.mockResolvedValue(pairs.map(([lot_id, quantity]) => ({ lot_id, _sum: { mov_quantity: quantity } })));

beforeEach(() => jest.clearAllMocks());

describe("stockLedger: obtener el lote de una compra", () => {
  const product = { prd_id: 35, prd_code: "35" };
  const expiryDate = new Date("2027-06-30T00:00:00Z");
  const existing = (extra = {}) => ({
    lot_id: 5,
    lot_expiry_date: expiryDate,
    bra_id: 2,
    lab_id: 3,
    lot_sanitary_registration: "INVIMA 2021DM-0023559",
    tbl_brands: { bra_name: "MARCA A" },
    tbl_laboratories: { lab_name: "LAB A" },
    ...extra,
  });
  const args = (extra = {}) => ({ product, lotNumber: "L1", expiryDate, brandId: 2, laboratoryId: 3, sanitaryRegistration: "invima 2021DM-0023559 ", purId: 9, ctx, ...extra });

  it("crea el lote nuevo con su marca, laboratorio y registro", async () => {
    tx.tbl_inventory_lots.findFirst.mockResolvedValue(null);
    tx.tbl_inventory_lots.create.mockResolvedValue({ lot_id: 6 });
    await obtainLot(tx, args());
    expect(tx.tbl_inventory_lots.create.mock.calls[0][0].data).toEqual({
      prd_id: 35,
      lot_number: "L1",
      lot_expiry_date: expiryDate,
      bra_id: 2,
      lab_id: 3,
      lot_sanitary_registration: "INVIMA 2021DM-0023559",
      pur_id: 9,
      lot_create_by: 1,
    });
  });

  it("el lote sin número no guarda marca, laboratorio ni registro", async () => {
    tx.tbl_inventory_lots.findFirst.mockResolvedValue(null);
    tx.tbl_inventory_lots.create.mockResolvedValue({ lot_id: 6 });
    await obtainLot(tx, args({ lotNumber: null, expiryDate: null }));
    expect(tx.tbl_inventory_lots.create.mock.calls[0][0].data).toEqual({ prd_id: 35, lot_number: null, lot_expiry_date: null, pur_id: 9, lot_create_by: 1 });
  });

  it("reutiliza el lote existente con los mismos datos (registro sin distinguir mayúsculas)", async () => {
    tx.tbl_inventory_lots.findFirst.mockResolvedValue(existing());
    await expect(obtainLot(tx, args())).resolves.toMatchObject({ lot_id: 5 });
    expect(tx.tbl_inventory_lots.create).not.toHaveBeenCalled();
  });

  it.each([
    ["otra marca", { brandId: 7 }],
    ["otro laboratorio", { laboratoryId: null }],
    ["otro registro", { sanitaryRegistration: "INVIMA 2024DM-0028356" }],
  ])("bloquea el mismo lote con %s (409)", async (_name, extra) => {
    tx.tbl_inventory_lots.findFirst.mockResolvedValue(existing());
    await expect(obtainLot(tx, args(extra))).rejects.toMatchObject({
      statusCode: 409,
      message: "El lote L1 de 35 ya existe con marca MARCA A, laboratorio LAB A y registro INVIMA 2021DM-0023559. Corrige la línea o usa otro número de lote.",
    });
  });

  it("un dato vacío del lote existente se nombra \"sin dato\"", async () => {
    tx.tbl_inventory_lots.findFirst.mockResolvedValue(existing({ bra_id: null, tbl_brands: null }));
    await expect(obtainLot(tx, args())).rejects.toMatchObject({ message: expect.stringContaining("marca sin dato,") });
  });
});

describe("stockLedger: costo del lote", () => {
  it("promedia las entradas de compra vigentes de cada lote; sin entradas, null", async () => {
    tx.tbl_inventory_movements.findMany.mockResolvedValue([
      { lot_id: 1, mov_quantity: 10, mov_unit_cost: D("1000") },
      { lot_id: 1, mov_quantity: 10, mov_unit_cost: D("1200") },
    ]);
    const costs = await lotUnitCosts(tx, [1, 2, 1]);
    expect(costs.get(1).toFixed(2)).toBe("1100.00");
    expect(costs.get(2)).toBeNull();
    expect(tx.tbl_inventory_movements.findMany.mock.calls[0][0].where).toEqual({ lot_id: { in: [1, 2] }, mov_type: { in: ["PURCHASE", "PURCHASE_CANCEL"] } });
  });
});

describe("stockLedger: salida de una venta", () => {
  const line = (extra = {}) => ({ sllId: 70, lotId: 1, quantity: 4, unitCost: D("1100"), serIds: [], label: "del lote L1 de 35", ...extra });

  it("escribe una salida negativa por línea con la venta y su costo", async () => {
    stockIs([[1, 10]]);
    await removeStock(tx, { salId: 9, lines: [line()], ctx });
    expect(tx.tbl_inventory_movements.createMany.mock.calls[0][0].data).toEqual([
      { lot_id: 1, mov_type: "SALE", mov_quantity: -4, mov_unit_cost: D("1100"), sal_id: 9, sll_id: 70, mov_create_by: 1 },
    ]);
  });

  it("suma lo que varias líneas sacan del mismo lote: si no alcanza, 409 con lo disponible (INV-I1)", async () => {
    stockIs([[1, 6]]);
    await expect(removeStock(tx, { salId: 9, lines: [line(), line({ sllId: 71 })], ctx })).rejects.toMatchObject({
      statusCode: 409,
      message: "Del lote L1 de 35 hay 6; la venta saca 8.",
      data: { lotId: 1, available: 6 },
    });
    expect(tx.tbl_inventory_movements.createMany).not.toHaveBeenCalled();
  });

  it("marca vendidos los seriales del lote; uno ya vendido es 409", async () => {
    stockIs([[1, 10]]);
    tx.tbl_inventory_serials.findMany.mockResolvedValue([{ ser_id: 5, ser_serial: "S1", ser_state: "IN_STOCK", lot_id: 1 }]);
    await removeStock(tx, { salId: 9, lines: [line({ serIds: [5] })], ctx });
    expect(tx.tbl_inventory_serials.updateMany).toHaveBeenCalledWith({ where: { ser_id: { in: [5] } }, data: { ser_state: "SOLD", ser_update_by: 1 } });

    jest.clearAllMocks();
    stockIs([[1, 10]]);
    tx.tbl_inventory_serials.findMany.mockResolvedValue([{ ser_id: 5, ser_serial: "S1", ser_state: "SOLD", lot_id: 1 }]);
    await expect(removeStock(tx, { salId: 9, lines: [line({ serIds: [5] })], ctx })).rejects.toMatchObject({ statusCode: 409, message: "El serial S1 ya se vendió." });
  });

  it("un serial de otro lote: 400", async () => {
    stockIs([[1, 10]]);
    tx.tbl_inventory_serials.findMany.mockResolvedValue([{ ser_id: 5, ser_serial: "S1", ser_state: "IN_STOCK", lot_id: 2 }]);
    await expect(removeStock(tx, { salId: 9, lines: [line({ serIds: [5] })], ctx })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("stockLedger: anulación de una venta", () => {
  it("devuelve cada salida al mismo lote con el mismo costo y los seriales a existencia", async () => {
    await returnStock(tx, { salId: 9, exits: [{ lot_id: 1, mov_quantity: -4, mov_unit_cost: D("1100"), sll_id: 70 }], serIds: [5], ctx });
    expect(tx.tbl_inventory_movements.createMany.mock.calls[0][0].data).toEqual([
      { lot_id: 1, mov_type: "SALE_CANCEL", mov_quantity: 4, mov_unit_cost: D("1100"), sal_id: 9, sll_id: 70, mov_create_by: 1 },
    ]);
    expect(tx.tbl_inventory_serials.updateMany).toHaveBeenCalledWith({ where: { ser_id: { in: [5] }, ser_state: "SOLD" }, data: { ser_state: "IN_STOCK", ser_update_by: 1 } });
  });
});
