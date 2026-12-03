import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const notificationsMock = {
  NOTIFICATION_TYPES: { LOT_EXPIRING: "LOT_EXPIRING", LOT_EXPIRED: "LOT_EXPIRED", LOW_STOCK: "LOW_STOCK", EMAIL_FAILED: "EMAIL_FAILED" },
  findUsersWithPermission: jest.fn(),
  createNotifications: jest.fn(async (tx, items) => items.map((item, index) => ({ ntf_id: index + 1, use_id: item.useId, ...item }))),
  publishNotifications: jest.fn(),
};
jest.unstable_mockModule("../../../../src/common/services/notification.service.js", () => notificationsMock);
const alerts = await import("../../../../src/modules/inventory/stock/stockAlerts.js");

const day = (text) => new Date(`${text}T00:00:00.000Z`);
const NOW = new Date("2026-12-02T12:00:00.000Z");
const tx = prismaMock;

/** Existencia por lote para stockByLot (groupBy de movimientos). */
const stockIs = (byLot) =>
  prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue(Object.entries(byLot).map(([lotId, qty]) => ({ lot_id: Number(lotId), _sum: { mov_quantity: qty } })));

beforeEach(() => {
  jest.clearAllMocks();
  notificationsMock.findUsersWithPermission.mockResolvedValue([3, 9]);
  prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_value: "6" });
});

describe("existencia baja", () => {
  const product = (min) => ({ prd_id: 35, prd_code: "35", prd_name: "SUERO FISIOLÓGICO", prd_min_stock: min });

  beforeEach(() => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([
      { lot_id: 1, prd_id: 35 },
      { lot_id: 2, prd_id: 35 },
    ]);
    stockIs({ 1: 3, 2: 2 }); // después de la salida: 5 en total
  });

  it("suma lo que sale por producto e ignora cantidades no positivas", () => {
    expect(
      alerts.removedByProduct([
        { prdId: 35, quantity: 2 },
        { prdId: 35, quantity: 1 },
        { prdId: 40, quantity: 0 },
      ])
    ).toEqual(new Map([[35, 3]]));
  });

  it("avisa al cruzar el mínimo hacia abajo (antes 6, después 5, mínimo 5), uno por destinatario", async () => {
    prismaMock.tbl_products.findMany.mockResolvedValue([product(5)]);
    const rows = await alerts.notifyLowStockCrossings(tx, new Map([[35, 1]]));
    expect(rows).toHaveLength(2);
    expect(notificationsMock.findUsersWithPermission).toHaveBeenCalledWith(400);
    expect(notificationsMock.createNotifications).toHaveBeenCalledWith(tx, [
      expect.objectContaining({
        useId: 3,
        type: "LOW_STOCK",
        title: "Existencia baja: 35",
        body: "SUERO FISIOLÓGICO: quedan 5 en existencia; el mínimo es 5.",
        link: "/inventory/stock?level=LOW&product=35",
      }),
      expect.objectContaining({ useId: 9 }),
    ]);
    expect(notificationsMock.publishNotifications).not.toHaveBeenCalled(); // la publica el llamador tras el commit
  });

  it("no vuelve a avisar si ya estaba en el mínimo o por debajo (antes 5, mínimo 5)", async () => {
    stockIs({ 1: 2, 2: 2 }); // después 4, antes 5
    prismaMock.tbl_products.findMany.mockResolvedValue([product(5)]);
    await expect(alerts.notifyLowStockCrossings(tx, new Map([[35, 1]]))).resolves.toEqual([]);
    expect(notificationsMock.createNotifications).not.toHaveBeenCalled();
  });

  it("sin mínimo no avisa ni consulta la existencia", async () => {
    prismaMock.tbl_products.findMany.mockResolvedValue([product(null)]);
    await expect(alerts.notifyLowStockCrossings(tx, new Map([[35, 50]]))).resolves.toEqual([]);
    expect(prismaMock.tbl_inventory_lots.findMany).not.toHaveBeenCalled();
  });

  it("sin salidas no consulta nada", async () => {
    await expect(alerts.notifyLowStockCrossings(tx, new Map())).resolves.toEqual([]);
    expect(prismaMock.tbl_products.findMany).not.toHaveBeenCalled();
  });
});

describe("job lotExpiry", () => {
  const lot = (id, expiry, { expiring = null, expired = null, number = `L${id}` } = {}) => ({
    lot_id: id,
    lot_number: number,
    lot_expiry_date: day(expiry),
    lot_expiring_notified_at: expiring,
    lot_expired_notified_at: expired,
    tbl_products: { prd_code: `P${id}` },
  });

  beforeEach(() => {
    prismaMock.tbl_inventory_lots.updateMany.mockImplementation(async ({ where }) => ({ count: where.lot_id.in.length }));
  });

  it("busca hasta el umbral del parámetro (6 meses) los lotes sin marca", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([]);
    stockIs({});
    await expect(alerts.runLotExpiryAlerts({ now: NOW })).resolves.toEqual({ expiring: 0, expired: 0, notifications: 0 });
    expect(prismaMock.tbl_inventory_lots.findMany.mock.calls[0][0].where).toEqual({
      lot_expiry_date: { not: null, lte: day("2027-06-02") },
      OR: [{ lot_expiring_notified_at: null }, { lot_expired_notified_at: null }],
    });
    expect(notificationsMock.createNotifications).not.toHaveBeenCalled();
  });

  it("un resumen por etapa y destinatario; el vencido marca las dos etapas; sin existencia no se marca", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([
      lot(1, "2026-11-30"), // vencido, nunca avisó
      lot(2, "2027-01-15"), // por vencer
      lot(3, "2027-02-01"), // por vencer, sin existencia
      lot(4, "2026-10-01", { expiring: NOW }), // vencido que ya avisó "por vencer"
      lot(5, "2027-03-01", { expiring: NOW }), // por vencer ya avisado: nada
    ]);
    stockIs({ 1: 4, 2: 10, 3: 0, 4: 1, 5: 7 });

    await expect(alerts.runLotExpiryAlerts({ now: NOW })).resolves.toEqual({ expiring: 1, expired: 2, notifications: 4 });

    const marks = prismaMock.tbl_inventory_lots.updateMany.mock.calls.map(([args]) => [Object.keys(args.data)[0], args.where.lot_id.in]);
    expect(marks).toEqual([
      ["lot_expired_notified_at", [1, 4]],
      ["lot_expiring_notified_at", [1]],
      ["lot_expiring_notified_at", [2]],
    ]);
    const items = notificationsMock.createNotifications.mock.calls[0][1];
    expect(items.map((i) => [i.useId, i.type])).toEqual([
      [3, "LOT_EXPIRING"],
      [3, "LOT_EXPIRED"],
      [9, "LOT_EXPIRING"],
      [9, "LOT_EXPIRED"],
    ]);
    expect(items[0]).toMatchObject({
      title: "1 lote entró en aviso de vencimiento",
      body: "P2 · lote L2 · vence 2027-01-15 · existencia 10",
      link: "/inventory/stock?expiry=EXPIRING",
    });
    expect(items[1]).toMatchObject({ title: "2 lotes vencieron con existencia", link: "/inventory/stock?expiry=EXPIRED" });
    expect(notificationsMock.publishNotifications).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ ntf_id: 1 })]));
  });

  it("si otra corrida ya marcó un lote, falla sin avisar (no duplica)", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([lot(2, "2027-01-15")]);
    stockIs({ 2: 10 });
    prismaMock.tbl_inventory_lots.updateMany.mockResolvedValue({ count: 0 });
    await expect(alerts.runLotExpiryAlerts({ now: NOW })).rejects.toThrow(alerts.CONFLICT_MESSAGE);
    expect(notificationsMock.createNotifications).not.toHaveBeenCalled();
    expect(notificationsMock.publishNotifications).not.toHaveBeenCalled();
  });

  it("sin destinatarios igual marca los lotes", async () => {
    notificationsMock.findUsersWithPermission.mockResolvedValue([]);
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([lot(2, "2027-01-15")]);
    stockIs({ 2: 10 });
    await expect(alerts.runLotExpiryAlerts({ now: NOW })).resolves.toEqual({ expiring: 1, expired: 0, notifications: 0 });
    expect(prismaMock.tbl_inventory_lots.updateMany).toHaveBeenCalledTimes(1);
  });

  it("el resumen lleva hasta 10 lotes y cuenta el resto", () => {
    const lots = Array.from({ length: 12 }, (_, i) => ({ ...lot(i + 1, "2027-01-15", { number: null }), quantity: 1 }));
    const lines = alerts.summaryBody(lots).split("\n");
    expect(lines).toHaveLength(11);
    expect(lines[0]).toBe("P1 · lote sin lote · vence 2027-01-15 · existencia 1");
    expect(lines[10]).toBe("y 2 más.");
  });
});
