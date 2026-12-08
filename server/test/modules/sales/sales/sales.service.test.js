import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/sales/sales/sales.service.js");
const { PRODUCT_TYPES } = await import("../../../../src/common/constants/productTypes.constants.js");
const { payloadHash } = await import("../../../../src/common/services/idempotency.service.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";
const D = (value) => new Prisma.Decimal(value);
const day = (text) => new Date(`${text}T00:00:00.000Z`);

const product = { prd_id: 7, prd_code: "35", prd_name: "OMEPRAZOL", pty_id: PRODUCT_TYPES.MEDICATION.id, prd_tracks_lot: true, prd_tracks_expiry: true, sta_id: 1 };
const lot = { lot_id: 90, prd_id: 7, lot_number: "L1", lot_expiry_date: day("2027-06-30") };

const input = (extra = {}) => ({
  cusId: 3,
  cadId: 30,
  saleDate: "2026-11-30",
  notes: null,
  lines: [{ prdId: 7, lotId: 90, quantity: 4, unitPrice: "5000", serIds: [] }],
  ...extra,
});

const storedLine = (extra = {}) => ({
  sll_id: 70,
  sal_id: 4,
  sll_order: 1,
  prd_id: 7,
  lot_id: 90,
  sll_quantity: 4,
  sll_unit_price: D("5000"),
  sll_vat_rate: D("0"),
  sll_subtotal: D("20000"),
  sll_vat: D("0"),
  sll_total: D("20000"),
  sll_unit_cost: null,
  tbl_sale_line_serials: [],
  ...extra,
});

const storedSale = (extra = {}) => ({
  sal_id: 4,
  cus_id: 3,
  cad_id: 30,
  sal_date: day("2026-11-30"),
  sal_state: "DRAFT",
  sal_subtotal: D("20000"),
  sal_vat: D("0"),
  sal_total: D("20000"),
  sal_notes: null,
  sta_id: 1,
  tbl_sale_lines: [storedLine()],
  ...extra,
});

const lockedTables = () => prismaMock.$queryRawUnsafe.mock.calls.map((call) => call[0].match(/FROM (\w+)/)[1]);

/** tbl_sales.findUnique: la búsqueda por clave de idempotencia no encuentra nada; por id, la venta. */
const saleIs = (row) => prismaMock.tbl_sales.findUnique.mockImplementation(({ where }) => Promise.resolve(where.sal_idempotency_key ? null : row));

const stockIs = (quantity) => prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([{ lot_id: 90, _sum: { mov_quantity: quantity } }]);

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_customers.findUnique.mockResolvedValue({ sta_id: 1 });
  prismaMock.tbl_customer_addresses.findUnique.mockResolvedValue({ cus_id: 3, cad_active: true });
  prismaMock.tbl_products.findMany.mockResolvedValue([product]);
  prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([lot]);
  prismaMock.tbl_sale_status_history.findUnique.mockResolvedValue(null);
  prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([]);
  prismaMock.tbl_inventory_serials.findMany.mockResolvedValue([]);
});

describe("sales.service: borrador", () => {
  it("crear bloquea cliente y productos, guarda las líneas con el lote y la clave; no toca el inventario", async () => {
    saleIs(null);
    prismaMock.tbl_sales.create.mockResolvedValue({ sal_id: 4 });
    const result = await service.saveSale({ salId: 0, input: input(), ctx, idempotencyKey: KEY });
    expect(result).toEqual({ message: "Venta guardada como borrador.", salId: 4, number: "V-000004" });
    expect(lockedTables()).toEqual(["tbl_customers", "tbl_products"]);
    const created = prismaMock.tbl_sales.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ sal_state: "DRAFT", cus_id: 3, cad_id: 30, sal_idempotency_key: KEY });
    expect(created.sal_total.toFixed(2)).toBe("20000.00");
    expect(prismaMock.tbl_sale_lines.create.mock.calls[0][0].data).toMatchObject({ sal_id: 4, prd_id: 7, lot_id: 90, sll_quantity: 4 });
    expect(prismaMock.tbl_inventory_movements.createMany).not.toHaveBeenCalled();
    expect(prismaMock.tbl_audit_log.createMany).toHaveBeenCalled();
  });

  it("dirección de otro cliente o inactiva: 400", async () => {
    saleIs(null);
    prismaMock.tbl_customer_addresses.findUnique.mockResolvedValue({ cus_id: 99, cad_active: true });
    await expect(service.saveSale({ salId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
    prismaMock.tbl_customer_addresses.findUnique.mockResolvedValue({ cus_id: 3, cad_active: false });
    await expect(service.saveSale({ salId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("cliente inactivo en una venta nueva: 400", async () => {
    saleIs(null);
    prismaMock.tbl_customers.findUnique.mockResolvedValue({ sta_id: 2 });
    await expect(service.saveSale({ salId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("la casilla 'Actualizar el precio del producto' sin el permiso: 403", async () => {
    saleIs(null);
    const lines = [{ prdId: 7, lotId: 90, quantity: 4, unitPrice: "5000", serIds: [], updateProductPrice: true }];
    await expect(service.saveSale({ salId: 0, input: input({ lines }), ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 403 });
    expect(prismaMock.tbl_sales.create).not.toHaveBeenCalled();
  });

  it("con el permiso guarda la casilla y el porcentaje; dos precios marcados del mismo producto: 400", async () => {
    saleIs(null);
    prismaMock.tbl_sales.create.mockResolvedValue({ sal_id: 4 });
    const marked = { prdId: 7, lotId: 90, quantity: 4, unitPrice: "5000", serIds: [], updateProductPrice: true, profitPercent: "56.25" };
    await service.saveSale({ salId: 0, input: input({ lines: [marked] }), canEditPrice: true, ctx, idempotencyKey: KEY });
    const line = prismaMock.tbl_sale_lines.create.mock.calls[0][0].data;
    expect(line.sll_update_product_price).toBe(true);
    expect(line.sll_profit_percent.toFixed(2)).toBe("56.25");
    expect(prismaMock.tbl_products.update).not.toHaveBeenCalled();

    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([lot, { ...lot, lot_id: 91, lot_number: "L2" }]);
    const lines = [marked, { ...marked, lotId: 91, unitPrice: "5100" }];
    await expect(service.saveSale({ salId: 0, input: input({ lines }), canEditPrice: true, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "35 tiene dos precios de venta distintos.",
    });
  });

  it("editar bloquea la venta primero y reemplaza las líneas", async () => {
    saleIs(storedSale());
    await service.saveSale({ salId: 4, input: input({ lines: [{ prdId: 7, lotId: null, quantity: 2, unitPrice: "4500", serIds: [] }] }), ctx });
    expect(lockedTables()).toEqual(["tbl_sales", "tbl_customers", "tbl_products"]);
    expect(prismaMock.tbl_sale_lines.deleteMany).toHaveBeenCalledWith({ where: { sal_id: 4 } });
    expect(prismaMock.tbl_sale_lines.create.mock.calls[0][0].data).toMatchObject({ sll_quantity: 2, lot_id: null });
  });

  it("editar o eliminar una despachada: 409", async () => {
    saleIs(storedSale({ sal_state: "DISPATCHED" }));
    await expect(service.saveSale({ salId: 4, input: input(), ctx })).rejects.toMatchObject({ statusCode: 409, message: "Una venta despachada no se puede editar." });
    await expect(service.deleteSale({ salId: 4, ctx })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("sales.service: lotes disponibles", () => {
  it("solo los lotes con existencia, en orden FEFO, con el vencido marcado como no vendible", async () => {
    prismaMock.tbl_products.findFirst.mockResolvedValue({ ...product, prd_sale_price: D("5000") });
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([
      { lot_id: 1, prd_id: 7, lot_number: "LATE", lot_expiry_date: day("2029-01-31") },
      { lot_id: 2, prd_id: 7, lot_number: "SOON", lot_expiry_date: day("2027-01-31"), lot_sanitary_registration: "INVIMA 2021DM-0023559", tbl_brands: { bra_name: "MARCA A" } },
      { lot_id: 3, prd_id: 7, lot_number: "OLD", lot_expiry_date: day("2026-10-31") },
      { lot_id: 4, prd_id: 7, lot_number: "EMPTY", lot_expiry_date: day("2026-12-31") },
    ]);
    prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([
      { lot_id: 1, _sum: { mov_quantity: 5 } },
      { lot_id: 2, _sum: { mov_quantity: 3 } },
      { lot_id: 3, _sum: { mov_quantity: 1 } },
      { lot_id: 4, _sum: { mov_quantity: 0 } },
    ]);
    prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_value: "6" });
    const result = await service.getAvailableLots({ prdId: 7, date: "2026-12-02" });
    expect(result.product).toMatchObject({ code: "35", salePrice: "5000.00", tracksStock: true });
    expect(result.lots.map((l) => [l.lotNumber, l.stock, l.expiryState, l.sellable])).toEqual([
      ["OLD", 1, "EXPIRED", false],
      ["SOON", 3, "EXPIRING", true],
      ["LATE", 5, "OK", true],
    ]);
    expect(result.lots[1]).toMatchObject({ brandName: "MARCA A", laboratoryName: null, sanitaryRegistration: "INVIMA 2021DM-0023559" });
  });

  it("el costo de cada lote solo va con el permiso de cambiar el precio", async () => {
    prismaMock.tbl_products.findFirst.mockResolvedValue({ ...product, prd_sale_price: D("5000"), prd_profit_percent: D("25") });
    prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([{ lot_id: 90, _sum: { mov_quantity: 5 } }]);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([{ lot_id: 90, mov_quantity: 5, mov_unit_cost: D("3200") }]);
    prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_value: "6" });
    const without = await service.getAvailableLots({ prdId: 7, date: "2026-12-02" });
    expect(without.lots[0]).not.toHaveProperty("unitCost");
    const withCost = await service.getAvailableLots({ prdId: 7, date: "2026-12-02", withCost: true });
    expect(withCost.product.profitPercent).toBe("25.00");
    expect(withCost.lots[0].unitCost).toBe("3200.00");
  });

  it("un servicio no tiene lotes", async () => {
    prismaMock.tbl_products.findFirst.mockResolvedValue({ prd_id: 8, prd_code: "DOM", prd_name: "DOMICILIO", pty_id: PRODUCT_TYPES.SERVICE.id, sta_id: 1, prd_sale_price: D("8000") });
    const result = await service.getAvailableLots({ prdId: 8, date: null });
    expect(result).toMatchObject({ product: { tracksStock: false }, lots: [] });
    expect(prismaMock.tbl_inventory_lots.findMany).not.toHaveBeenCalled();
  });
});

describe("sales.service: buscar productos vendibles", () => {
  it("una opción por lote con existencia y no vencido (FEFO, con marca y registro del lote), y los servicios", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([
      { lot_id: 1, prd_id: 7, lot_number: "B2", lot_expiry_date: day("2028-01-31"), lot_sanitary_registration: "INVIMA 2024DM-0028356", tbl_brands: { bra_name: "MARCA B" }, tbl_laboratories: null },
      { lot_id: 2, prd_id: 7, lot_number: "A1", lot_expiry_date: day("2027-05-31"), lot_sanitary_registration: "INVIMA 2021DM-0023559", tbl_brands: { bra_name: "MARCA A" }, tbl_laboratories: { lab_name: "LAB A" } },
      { lot_id: 3, prd_id: 9, lot_number: "C3", lot_expiry_date: null },
    ]);
    prismaMock.tbl_products.findMany.mockResolvedValueOnce([{ prd_id: 8 }]).mockResolvedValueOnce([
      { ...product, prd_sale_price: D("5000") },
      { prd_id: 8, prd_code: "DOM", prd_name: "DOMICILIO", pty_id: PRODUCT_TYPES.SERVICE.id, sta_id: 1, prd_sale_price: D("8000") },
    ]);
    prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([
      { lot_id: 1, _sum: { mov_quantity: 5 } },
      { lot_id: 2, _sum: { mov_quantity: 3 } },
      { lot_id: 3, _sum: { mov_quantity: 0 } },
    ]);
    const result = await service.searchSaleProducts({ search: "ome", date: "2026-12-02" });

    const lotsWhere = prismaMock.tbl_inventory_lots.findMany.mock.calls[0][0].where;
    expect(lotsWhere.OR).toEqual([{ lot_expiry_date: null }, { lot_expiry_date: { gte: day("2026-12-02") } }]);
    expect(lotsWhere.tbl_products).toMatchObject({ sta_id: 1, pty_id: { notIn: [PRODUCT_TYPES.SERVICE.id] } });
    // El producto 9 no tiene existencia: no se consulta.
    expect(prismaMock.tbl_products.findMany.mock.calls[1][0].where).toEqual({ prd_id: { in: [7, 8] } });
    expect(result.map((o) => [o.value, o.prdId, o.lotId, o.lotNumber, o.available, o.salePrice])).toEqual([
      ["7-2", 7, 2, "A1", 3, "5000.00"],
      ["7-1", 7, 1, "B2", 5, "5000.00"],
      ["8", 8, null, null, null, "8000.00"],
    ]);
    expect(result[0]).toMatchObject({ expiryDate: "2027-05-31", brandName: "MARCA A", laboratoryName: "LAB A", sanitaryRegistration: "INVIMA 2021DM-0023559" });
    expect(result[1]).toMatchObject({ brandName: "MARCA B", laboratoryName: null, sanitaryRegistration: "INVIMA 2024DM-0028356" });
  });

  it("sin nada vendible: lista vacía sin otra consulta", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([]);
    prismaMock.tbl_products.findMany.mockResolvedValueOnce([]);
    expect(await service.searchSaleProducts({ search: "", date: null })).toEqual([]);
    expect(prismaMock.tbl_products.findMany).toHaveBeenCalledTimes(1);
  });
});

describe("sales.service: despachar", () => {
  beforeEach(() => {
    prismaMock.tbl_sales.findFirst.mockResolvedValue({ cus_id: 3, tbl_sale_lines: [{ prd_id: 7, lot_id: 90 }] });
    saleIs(storedSale());
    stockIs(10);
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([{ lot_id: 90, mov_quantity: 10, mov_unit_cost: D("3200") }]);
  });

  it("bloquea VENTA → CLIENTE → PRODUCTO → LOTE, guarda el costo del lote, saca la existencia y cambia el estado", async () => {
    const result = await service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY });
    expect(result).toMatchObject({ salId: 4, state: "DISPATCHED", units: 4 });
    expect(lockedTables()).toEqual(["tbl_sales", "tbl_customers", "tbl_products", "tbl_inventory_lots"]);
    expect(prismaMock.tbl_sale_lines.update).toHaveBeenCalledWith({ where: { sll_id: 70 }, data: { sll_unit_cost: D("3200") } });
    expect(prismaMock.tbl_inventory_movements.createMany.mock.calls[0][0].data).toEqual([
      { lot_id: 90, mov_type: "SALE", mov_quantity: -4, mov_unit_cost: D("3200"), sal_id: 4, sll_id: 70, mov_create_by: 1 },
    ]);
    expect(prismaMock.tbl_sales.update.mock.calls[0][0].data).toMatchObject({ sal_state: "DISPATCHED", sal_dispatched_at: expect.any(Date) });
    expect(prismaMock.tbl_sale_status_history.create.mock.calls[0][0].data).toMatchObject({
      ssh_action: "dispatch",
      ssh_from_state: "DRAFT",
      ssh_to_state: "DISPATCHED",
      ssh_idempotency_key: KEY,
    });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_entity: "VENTA", aud_operation: "DESPACHAR" });
  });

  it("si el producto cruza su existencia mínima, crea el aviso en la transacción (SPEC_NOTIFICACIONES, etapa E)", async () => {
    // El mock deja la existencia del lote en 10 después de sacar 4: antes 14 > 10, después 10 <= 10.
    prismaMock.tbl_products.findMany.mockResolvedValue([{ ...product, prd_min_stock: 10 }]);
    prismaMock.tbl_users.findMany.mockResolvedValue([{ use_id: 5, pro_id: 2 }]);
    prismaMock.tbl_profile_permissions.findMany.mockResolvedValue([{ pro_id: 2 }]);
    prismaMock.tbl_user_permissions.findMany.mockResolvedValue([]);
    prismaMock.tbl_notifications.create.mockImplementation(async ({ data }) => ({ ntf_id: 1, ...data }));
    await service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_notifications.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.tbl_notifications.create.mock.calls[0][0].data).toMatchObject({
      use_id: 5,
      ntf_type: "LOW_STOCK",
      ntf_title: "Existencia baja: 35",
      ntf_link: "/inventory/stock?level=LOW&product=35",
    });
  });

  it("sin existencia mínima no avisa", async () => {
    prismaMock.tbl_products.findMany.mockResolvedValue([{ ...product, prd_min_stock: null }]);
    await service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_notifications.create).not.toHaveBeenCalled();
  });

  it("una línea con la casilla pasa su precio al producto, con el porcentaje sobre el costo del lote (INV-P1)", async () => {
    saleIs(storedSale({ tbl_sale_lines: [storedLine({ sll_unit_price: D("4000"), sll_update_product_price: true, sll_profit_percent: null })] }));
    prismaMock.tbl_products.findMany.mockResolvedValue([{ ...product, prd_sale_price: D("5000"), prd_profit_percent: null }]);
    const result = await service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY });
    expect(result.pricesUpdated).toBe(1);
    const update = prismaMock.tbl_products.update.mock.calls[0][0];
    expect(update.data.prd_sale_price.toFixed(2)).toBe("4000.00");
    // (4000 / 3200 − 1) × 100 = 25 %.
    expect(update.data.prd_profit_percent.toFixed(2)).toBe("25.00");
    const audits = prismaMock.tbl_audit_log.createMany.mock.calls.flatMap((call) => call[0].data);
    expect(audits).toContainEqual(expect.objectContaining({ aud_entity: "PRODUCTO", aud_field: "prd_sale_price", aud_old_value: "5000.00", aud_new_value: "4000.00" }));
  });

  it("sin la casilla, despachar no toca el precio del producto", async () => {
    const result = await service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY });
    expect(result.pricesUpdated).toBe(0);
    expect(prismaMock.tbl_products.update).not.toHaveBeenCalled();
  });

  it("existencia insuficiente: 409 con lo disponible y sin cambiar el estado (INV-I1)", async () => {
    stockIs(3);
    await expect(service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Del lote L1 de 35 hay 3; la venta saca 4.",
    });
    expect(prismaMock.tbl_sales.update).not.toHaveBeenCalled();
    expect(prismaMock.tbl_sale_status_history.create).not.toHaveBeenCalled();
  });

  it("lote vencido a la fecha de la venta: 400", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([{ ...lot, lot_expiry_date: day("2026-11-01") }]);
    await expect(service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "El lote L1 de 35 venció el 2026-11-01: no se puede despachar.",
    });
  });

  it("una línea sin lote: 400", async () => {
    prismaMock.tbl_sales.findFirst.mockResolvedValue({ cus_id: 3, tbl_sale_lines: [{ prd_id: 7, lot_id: null }] });
    saleIs(storedSale({ tbl_sale_lines: [storedLine({ lot_id: null })] }));
    await expect(service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400, message: "Indica el lote de 35." });
  });

  it("ya despachada con otra clave: 409", async () => {
    saleIs(storedSale({ sal_state: "DISPATCHED" }));
    await expect(service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 409, message: "La venta ya está despachada." });
  });

  it("el lote cambió entre la lectura y el bloqueo: 409 para reintentar", async () => {
    saleIs(storedSale({ tbl_sale_lines: [storedLine({ lot_id: 91 })] }));
    await expect(service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "La venta cambió mientras se procesaba. Intenta de nuevo.",
    });
  });

  it("el reintento con la misma clave devuelve el resultado guardado sin volver a sacar existencia", async () => {
    prismaMock.tbl_sale_status_history.findUnique.mockResolvedValue({
      sal_id: 4,
      ssh_action: "dispatch",
      ssh_to_state: "DISPATCHED",
      ssh_idempotency_hash: payloadHash({ salId: 4, action: "dispatch" }),
      ssh_create_by: 1,
    });
    await expect(service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY })).resolves.toEqual({
      message: "Venta despachada: la mercancía salió del inventario.",
      salId: 4,
      state: "DISPATCHED",
    });
    expect(prismaMock.tbl_inventory_movements.createMany).not.toHaveBeenCalled();
    expect(prismaMock.tbl_sales.update).not.toHaveBeenCalled();
  });

  it("la misma clave con otra venta: 422", async () => {
    prismaMock.tbl_sale_status_history.findUnique.mockResolvedValue({ sal_id: 5, ssh_action: "dispatch", ssh_idempotency_hash: payloadHash({ salId: 5, action: "dispatch" }), ssh_create_by: 1 });
    await expect(service.dispatchSale({ salId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 422 });
  });
});

describe("sales.service: anular", () => {
  beforeEach(() => {
    prismaMock.tbl_sales.findFirst.mockResolvedValue({ cus_id: 3, tbl_sale_lines: [{ prd_id: 7, lot_id: 90 }] });
    saleIs(storedSale({ sal_state: "DISPATCHED", tbl_sale_lines: [storedLine({ tbl_sale_line_serials: [{ ser_id: 5 }] })] }));
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([{ lot_id: 90, mov_quantity: -4, mov_unit_cost: D("3200"), sll_id: 70 }]);
  });

  it("devuelve las unidades al mismo lote, los seriales a existencia, y guarda el motivo", async () => {
    const result = await service.cancelSale({ salId: 4, trrId: 7, observation: null, ctx, idempotencyKey: KEY });
    expect(result).toMatchObject({ salId: 4, state: "CANCELLED" });
    expect(prismaMock.tbl_inventory_movements.createMany.mock.calls[0][0].data).toEqual([
      { lot_id: 90, mov_type: "SALE_CANCEL", mov_quantity: 4, mov_unit_cost: D("3200"), sal_id: 4, sll_id: 70, mov_create_by: 1 },
    ]);
    expect(prismaMock.tbl_inventory_serials.updateMany).toHaveBeenCalledWith({ where: { ser_id: { in: [5] }, ser_state: "SOLD" }, data: { ser_state: "IN_STOCK", ser_update_by: 1 } });
    expect(prismaMock.tbl_sale_status_history.create.mock.calls[0][0].data).toMatchObject({ ssh_action: "cancel", trr_id: 7, ssh_to_state: "CANCELLED" });
  });

  it("un motivo de compras o sin observación cuando es 'Otro': 400", async () => {
    await expect(service.cancelSale({ salId: 4, trrId: 1, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.cancelSale({ salId: 4, trrId: 9, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "Explica el motivo de la anulación.",
    });
  });

  it("con cuenta de cobro vigente: 409 que la nombra, sin tocar el inventario (SPEC_COBRO)", async () => {
    prismaMock.tbl_billing_documents.findFirst.mockResolvedValueOnce({ bdo_type: "CHARGE_ACCOUNT", bdo_number: 6325 });
    await expect(service.cancelSale({ salId: 4, trrId: 7, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Primero anula la cuenta de cobro CC-6325.",
    });
    expect(prismaMock.tbl_billing_documents.findFirst.mock.calls[0][0].where).toEqual({ bdo_active_sal_id: 4 });
    expect(prismaMock.tbl_inventory_movements.createMany).not.toHaveBeenCalled();
  });

  it("anular un borrador: 409", async () => {
    saleIs(storedSale());
    await expect(service.cancelSale({ salId: 4, trrId: 7, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("sales.service: listado", () => {
  it("cada venta trae el texto de la entrega (dirección y municipio), no solo la exportación", async () => {
    const address = { cad_id: 30, cad_name: "PRINCIPAL", cad_address: "CL. 13 #18-06", tbl_municipalities: { mun_name: "BARBOSA", tbl_departments: { dep_name: "ANTIOQUIA" } } };
    prismaMock.tbl_sales.findMany.mockResolvedValue([storedSale({ tbl_customer_addresses: address }), storedSale({ sal_id: 5, cad_id: null, tbl_customer_addresses: null })]);
    prismaMock.tbl_sales.count.mockResolvedValue(2);
    prismaMock.tbl_sales.groupBy.mockResolvedValue([]);

    const { results } = await service.paginationSales({ first: 0, rows: 10 });

    expect(results.map((s) => s.deliveryText)).toEqual(["CL. 13 #18-06, BARBOSA (ANTIOQUIA)", null]);
  });
});

describe("sales.service: detalle", () => {
  it("cada línea muestra lo devuelto en notas crédito emitidas (DESGLOSE_COBRO_ETAPA2, N15)", async () => {
    const line = storedLine({
      tbl_products: { ...product, prd_sale_price: D("5000"), prd_profit_percent: null },
      tbl_inventory_lots: lot,
      tbl_billing_document_lines: [{ bdl_quantity: 1 }, { bdl_quantity: 2 }],
    });
    prismaMock.tbl_sales.findFirst.mockResolvedValue(storedSale({ sal_state: "DISPATCHED", tbl_sale_lines: [line], tbl_sale_status_history: [] }));
    const sale = await service.getSale(4);
    expect(sale.lines[0]).toMatchObject({ quantity: 4, returnedQuantity: 3 });
    const query = prismaMock.tbl_sales.findFirst.mock.calls[0][0];
    expect(query.select.tbl_sale_lines.include.tbl_billing_document_lines.where).toEqual({ tbl_billing_documents: { bdo_type: "CREDIT_NOTE", bdo_state: "ISSUED" } });
  });
});
