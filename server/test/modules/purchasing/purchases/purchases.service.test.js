import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/purchasing/purchases/purchases.service.js");
const { PRODUCT_TYPES } = await import("../../../../src/common/constants/productTypes.constants.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";
const D = (value) => new Prisma.Decimal(value);
const day = (text) => new Date(`${text}T00:00:00.000Z`);

const product = { prd_id: 7, prd_code: "35", prd_name: "OMEPRAZOL", pty_id: PRODUCT_TYPES.MEDICATION.id, prd_tracks_lot: true, prd_tracks_expiry: true, sta_id: 1 };

const input = (extra = {}) => ({
  supId: 3,
  invoiceNumber: "FV-001",
  invoiceDate: "2026-11-30",
  notes: null,
  lines: [{ prdId: 7, quantity: 10, unitCost: "1200", vatRate: "0", lotNumber: "L1", expiryDate: "2028-01-31", serials: [] }],
  ...extra,
});

const storedLine = (extra = {}) => ({
  pul_id: 50,
  pur_id: 4,
  pul_order: 1,
  prd_id: 7,
  pul_quantity: 10,
  pul_unit_cost: D("1200"),
  pul_discount_percent: D("0"),
  pul_discount: D("0"),
  pul_vat_rate: D("0"),
  pul_subtotal: D("12000"),
  pul_purchase_discount: D("0"),
  pul_vat: D("0"),
  pul_total: D("12000"),
  pul_net_unit_cost: D("1200"),
  pul_lot_number: "L1",
  pul_expiry_date: day("2028-01-31"),
  tbl_purchase_line_serials: [],
  ...extra,
});

const storedPurchase = (extra = {}) => ({
  pur_id: 4,
  sup_id: 3,
  pur_invoice_number: "FV-001",
  pur_invoice_date: day("2026-11-30"),
  pur_state: "DRAFT",
  pur_subtotal: D("12000"),
  pur_vat: D("0"),
  pur_total: D("12000"),
  pur_notes: null,
  sta_id: 1,
  tbl_purchase_lines: [storedLine()],
  ...extra,
});

const lockedTables = () => prismaMock.$queryRawUnsafe.mock.calls.map((call) => call[0].match(/FROM (\w+)/)[1]);

/** tbl_purchases.findUnique: la búsqueda por clave de idempotencia no encuentra nada; por id, la compra. */
const purchaseIs = (row) =>
  prismaMock.tbl_purchases.findUnique.mockImplementation(({ where }) => Promise.resolve(where.pur_idempotency_key ? null : row));

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_suppliers.findUnique.mockResolvedValue({ sta_id: 1 });
  prismaMock.tbl_products.findMany.mockResolvedValue([product]);
  prismaMock.tbl_purchases.findFirst.mockResolvedValue(null);
  prismaMock.tbl_purchase_status_history.findUnique.mockResolvedValue(null);
  prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([]);
});

describe("purchases.service: borrador", () => {
  it("crear bloquea proveedor y productos, guarda las líneas con su total y la clave", async () => {
    purchaseIs(null);
    prismaMock.tbl_purchases.create.mockResolvedValue({ pur_id: 4 });
    const result = await service.savePurchase({ purId: 0, input: input(), ctx, idempotencyKey: KEY });
    expect(result).toEqual({ message: "Compra guardada como borrador.", purId: 4, number: "C-000004" });
    expect(lockedTables()).toEqual(["tbl_suppliers", "tbl_products"]);
    const created = prismaMock.tbl_purchases.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ pur_state: "DRAFT", pur_invoice_number: "FV-001", pur_idempotency_key: KEY });
    expect(created.pur_total.toFixed(2)).toBe("12000.00");
    expect(prismaMock.tbl_purchase_lines.create.mock.calls[0][0].data).toMatchObject({ pur_id: 4, prd_id: 7, pul_lot_number: "L1" });
    expect(prismaMock.tbl_audit_log.createMany).toHaveBeenCalled();
  });

  it("una línea leída de la factura enseña al proveedor su código y su equivalencia (DESGLOSE_LECTURA_FOTO)", async () => {
    purchaseIs(null);
    prismaMock.tbl_purchases.create.mockResolvedValue({ pur_id: 4 });
    const source = { key: "D:AGUJA 21G X 1 1 2", description: "AGUJA 21G X 1 1/2", invoiceUnits: 100, productUnits: 1 };
    const lines = [{ ...input().lines[0], source }, { ...input().lines[0], lotNumber: "L2" }];
    await service.savePurchase({ purId: 0, input: input({ lines }), ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_supplier_product_aliases.upsert).toHaveBeenCalledTimes(1);
    expect(prismaMock.tbl_supplier_product_aliases.upsert).toHaveBeenCalledWith({
      where: { sup_id_spa_key: { sup_id: 3, spa_key: "D:AGUJA 21G X 1 1 2" } },
      create: { sup_id: 3, spa_key: "D:AGUJA 21G X 1 1 2", prd_id: 7, spa_description: "AGUJA 21G X 1 1/2", spa_invoice_units: 100, spa_product_units: 1, spa_update_by: 1, spa_create_by: 1 },
      update: { prd_id: 7, spa_description: "AGUJA 21G X 1 1/2", spa_invoice_units: 100, spa_product_units: 1, spa_update_by: 1 },
    });
  });

  describe("con una factura que llegó por correo (SPEC_FACTURAS_CORREO)", () => {
    const save = () => service.savePurchase({ purId: 0, input: input({ rinId: 12 }), ctx, idempotencyKey: KEY });

    it("bloquea primero la factura y la deja registrada con la compra", async () => {
      purchaseIs(null);
      prismaMock.tbl_received_invoices.findUnique.mockResolvedValue({ rin_state: "PENDING" });
      prismaMock.tbl_purchases.create.mockResolvedValue({ pur_id: 4 });
      await save();
      expect(lockedTables()).toEqual(["tbl_received_invoices", "tbl_suppliers", "tbl_products"]);
      expect(prismaMock.tbl_received_invoices.update).toHaveBeenCalledWith({ where: { rin_id: 12 }, data: { rin_state: "REGISTERED", pur_id: 4, rin_update_by: 1 } });
      expect(prismaMock.tbl_received_invoice_status_history.create.mock.calls[0][0].data).toMatchObject({ rin_id: 12, rsh_action: "register", rsh_to_state: "REGISTERED" });
    });

    it("si otra persona ya la registró: 409 y no se crea la compra", async () => {
      purchaseIs(null);
      prismaMock.tbl_received_invoices.findUnique.mockResolvedValue({ rin_state: "REGISTERED" });
      await expect(save()).rejects.toMatchObject({ statusCode: 409, message: "La factura ya está registrada." });
      expect(prismaMock.tbl_purchases.create).not.toHaveBeenCalled();
    });
  });

  it("la misma factura del mismo proveedor: 409 con la compra existente", async () => {
    purchaseIs(null);
    prismaMock.tbl_purchases.findFirst.mockResolvedValue({ pur_id: 2 });
    await expect(service.savePurchase({ purId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Esa factura de ese proveedor ya está registrada.",
      data: { purId: 2, number: "C-000002" },
    });
  });

  it("proveedor inactivo en una compra nueva: 400", async () => {
    purchaseIs(null);
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue({ sta_id: 2 });
    await expect(service.savePurchase({ purId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("una marca o un laboratorio eliminados o inexistentes: 400", async () => {
    purchaseIs(null);
    prismaMock.tbl_brands.findMany.mockResolvedValue([]);
    const lines = [{ ...input().lines[0], braId: 9 }];
    await expect(service.savePurchase({ purId: 0, input: input({ lines }), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "La marca de 35 no está disponible.",
    });
    expect(prismaMock.tbl_brands.findMany.mock.calls[0][0].where).toEqual({ bra_id: { in: [9] }, sta_id: { not: 3 } });
    prismaMock.tbl_brands.findMany.mockResolvedValue([{ bra_id: 9 }]);
    prismaMock.tbl_laboratories.findMany.mockResolvedValue([]);
    await expect(service.savePurchase({ purId: 0, input: input({ lines: [{ ...lines[0], labId: 4 }] }), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "El laboratorio de 35 no está disponible.",
    });
  });

  it("editar bloquea la compra primero y reemplaza las líneas", async () => {
    purchaseIs(storedPurchase());
    await service.savePurchase({ purId: 4, input: input({ lines: [{ prdId: 7, quantity: 2, unitCost: "1000", vatRate: "19" }] }), ctx });
    expect(lockedTables()).toEqual(["tbl_purchases", "tbl_suppliers", "tbl_products"]);
    expect(prismaMock.tbl_purchase_lines.deleteMany).toHaveBeenCalledWith({ where: { pur_id: 4 } });
    expect(prismaMock.tbl_purchase_lines.create.mock.calls[0][0].data).toMatchObject({ pul_quantity: 2, pul_lot_number: null });
  });

  it("editar o eliminar una confirmada: 409", async () => {
    purchaseIs(storedPurchase({ pur_state: "CONFIRMED" }));
    await expect(service.savePurchase({ purId: 4, input: input(), ctx })).rejects.toMatchObject({ statusCode: 409, message: "Una compra confirmada no se puede editar." });
    await expect(service.deletePurchase({ purId: 4, ctx })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("purchases.service: precio de venta nuevo (SPEC_PRECIO_GANANCIA)", () => {
  const priced = (extra = {}) => ({ prdId: 7, quantity: 10, unitCost: "50000", vatRate: "0", lotNumber: "L1", expiryDate: "2028-01-31", newSalePrice: "60000", newProfitPercent: "20", ...extra });

  it("sin el permiso, enviar un precio nuevo da 403 y no escribe", async () => {
    purchaseIs(null);
    await expect(service.savePurchase({ purId: 0, input: input({ lines: [priced()] }), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 403,
      message: "No tienes permiso para cambiar el precio de venta.",
    });
    expect(prismaMock.tbl_purchases.create).not.toHaveBeenCalled();
  });

  it("con el permiso, la línea guarda el precio y el porcentaje; el borrador no cambia el producto (INV-P2)", async () => {
    purchaseIs(null);
    prismaMock.tbl_purchases.create.mockResolvedValue({ pur_id: 4 });
    await service.savePurchase({ purId: 0, input: input({ lines: [priced()] }), canEditPrice: true, ctx, idempotencyKey: KEY });
    const line = prismaMock.tbl_purchase_lines.create.mock.calls[0][0].data;
    expect(line.pul_new_sale_price.toFixed(2)).toBe("60000.00");
    expect(line.pul_new_profit_percent.toFixed(2)).toBe("20.00");
    expect(prismaMock.tbl_products.update).not.toHaveBeenCalled();
  });

  it("dos precios nuevos distintos del mismo producto: 400", async () => {
    purchaseIs(null);
    const lines = [priced(), priced({ lotNumber: "L2", newSalePrice: "61000", newProfitPercent: null })];
    await expect(service.savePurchase({ purId: 0, input: input({ lines }), canEditPrice: true, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "35 tiene dos precios de venta distintos.",
    });
  });

  it("porcentaje sin precio: 400", async () => {
    purchaseIs(null);
    const lines = [priced({ newSalePrice: null })];
    await expect(service.savePurchase({ purId: 0, input: input({ lines }), canEditPrice: true, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "El porcentaje de ganancia de 35 necesita el precio de venta.",
    });
  });

  it("editar sin el permiso conserva el precio nuevo que el borrador ya tenía para el producto", async () => {
    purchaseIs(storedPurchase({ tbl_purchase_lines: [storedLine({ pul_new_sale_price: D("60000"), pul_new_profit_percent: D("20") })] }));
    await service.savePurchase({ purId: 4, input: input(), ctx });
    const line = prismaMock.tbl_purchase_lines.create.mock.calls[0][0].data;
    expect(line.pul_new_sale_price.toFixed(2)).toBe("60000.00");
    expect(line.pul_new_profit_percent.toFixed(2)).toBe("20.00");
  });
});

describe("purchases.service: confirmar", () => {
  beforeEach(() => {
    prismaMock.tbl_purchases.findFirst.mockResolvedValue({ sup_id: 3, tbl_purchase_lines: [{ prd_id: 7 }] });
    purchaseIs(storedPurchase());
    prismaMock.tbl_inventory_lots.findFirst.mockResolvedValue(null);
    prismaMock.tbl_inventory_lots.create.mockResolvedValue({ lot_id: 90 });
    prismaMock.tbl_supplier_products.findFirst.mockResolvedValue(null);
  });

  it("crea el lote, la entrada y el costo por proveedor; cambia el estado con historial y bitácora", async () => {
    const result = await service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY });
    expect(result).toMatchObject({ purId: 4, state: "CONFIRMED", units: 10 });
    expect(lockedTables()).toEqual(["tbl_purchases", "tbl_suppliers", "tbl_products"]);
    expect(prismaMock.tbl_inventory_lots.create.mock.calls[0][0].data).toMatchObject({ prd_id: 7, lot_number: "L1", pur_id: 4 });
    expect(prismaMock.tbl_inventory_movements.create.mock.calls[0][0].data).toMatchObject({ lot_id: 90, mov_type: "PURCHASE", mov_quantity: 10, pur_id: 4, pul_id: 50 });
    expect(prismaMock.tbl_supplier_products.create.mock.calls[0][0].data).toMatchObject({ sup_id: 3, prd_id: 7, pur_id: 4 });
    expect(prismaMock.tbl_purchases.update.mock.calls[0][0].data).toMatchObject({ pur_state: "CONFIRMED", pur_confirmed_at: expect.any(Date) });
    expect(prismaMock.tbl_purchase_status_history.create.mock.calls[0][0].data).toMatchObject({
      psh_action: "confirm",
      psh_from_state: "DRAFT",
      psh_to_state: "CONFIRMED",
      psh_idempotency_key: KEY,
    });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_entity: "COMPRA", aud_operation: "CONFIRMAR" });
  });

  it("con descuentos, la entrada lleva el costo neto y el costo por proveedor el de antes con su %", async () => {
    purchaseIs(storedPurchase({ tbl_purchase_lines: [storedLine({ pul_discount_percent: D("5"), pul_net_unit_cost: D("1026") })] }));
    await service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_inventory_movements.create.mock.calls[0][0].data.mov_unit_cost.toFixed(2)).toBe("1026.00");
    const supplierCost = prismaMock.tbl_supplier_products.create.mock.calls[0][0].data;
    expect(supplierCost.spr_last_unit_cost.toFixed(2)).toBe("1200.00");
    expect(supplierCost.spr_last_discount_percent.toFixed(2)).toBe("5.00");
  });

  it("confirmar pasa el precio nuevo al producto con bitácora (INV-P1)", async () => {
    purchaseIs(storedPurchase({ tbl_purchase_lines: [storedLine({ pul_new_sale_price: D("60000"), pul_new_profit_percent: D("20") })] }));
    prismaMock.tbl_products.findMany.mockResolvedValue([{ ...product, prd_sale_price: D("48500"), prd_profit_percent: null }]);
    const result = await service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY });
    expect(result.pricesUpdated).toBe(1);
    const update = prismaMock.tbl_products.update.mock.calls[0][0];
    expect(update.where).toEqual({ prd_id: 7 });
    expect(update.data.prd_sale_price.toFixed(2)).toBe("60000.00");
    const audits = prismaMock.tbl_audit_log.createMany.mock.calls.flatMap((call) => call[0].data);
    expect(audits).toContainEqual(expect.objectContaining({ aud_entity: "PRODUCTO", aud_field: "prd_sale_price", aud_old_value: "48500.00", aud_new_value: "60000.00" }));
  });

  it("sin precio nuevo, confirmar no toca el producto", async () => {
    const result = await service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY });
    expect(result.pricesUpdated).toBe(0);
    expect(prismaMock.tbl_products.update).not.toHaveBeenCalled();
  });

  it("un lote existente con otro vencimiento: 409 y no cambia el estado", async () => {
    prismaMock.tbl_inventory_lots.findFirst.mockResolvedValue({ lot_id: 90, lot_number: "L1", lot_expiry_date: day("2027-06-30") });
    await expect(service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "El lote L1 de 35 ya existe con vencimiento 2027-06-30.",
    });
    expect(prismaMock.tbl_purchases.update).not.toHaveBeenCalled();
  });

  it("el lote nuevo guarda la marca, el laboratorio y el registro de la línea", async () => {
    purchaseIs(storedPurchase({ tbl_purchase_lines: [storedLine({ bra_id: 2, lab_id: 3, pul_sanitary_registration: "INVIMA 2021DM-0023559" })] }));
    await service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_inventory_lots.create.mock.calls[0][0].data).toMatchObject({ bra_id: 2, lab_id: 3, lot_sanitary_registration: "INVIMA 2021DM-0023559" });
  });

  it("un lote existente con otro registro sanitario: 409 y no cambia el estado", async () => {
    purchaseIs(storedPurchase({ tbl_purchase_lines: [storedLine({ pul_sanitary_registration: "INVIMA 2024DM-0028356" })] }));
    prismaMock.tbl_inventory_lots.findFirst.mockResolvedValue({ lot_id: 91, lot_number: "L1", lot_expiry_date: day("2028-01-31"), lot_sanitary_registration: "INVIMA 2021DM-0023559" });
    await expect(service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "El lote L1 de 35 ya existe con marca sin dato, laboratorio sin dato y registro INVIMA 2021DM-0023559. Corrige la línea o usa otro número de lote.",
    });
    expect(prismaMock.tbl_purchases.update).not.toHaveBeenCalled();
  });

  it("un lote existente con el mismo vencimiento recibe la entrada", async () => {
    prismaMock.tbl_inventory_lots.findFirst.mockResolvedValue({ lot_id: 91, lot_number: "L1", lot_expiry_date: day("2028-01-31") });
    await service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_inventory_lots.create).not.toHaveBeenCalled();
    expect(prismaMock.tbl_inventory_movements.create.mock.calls[0][0].data.lot_id).toBe(91);
  });

  it("sin lote en un producto que lo maneja: 400", async () => {
    purchaseIs(storedPurchase({ tbl_purchase_lines: [storedLine({ pul_lot_number: null })] }));
    await expect(service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400, message: "Indica el lote de 35." });
  });

  it("confirmar una ya confirmada con otra clave: 409", async () => {
    purchaseIs(storedPurchase({ pur_state: "CONFIRMED" }));
    await expect(service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 409, message: "La compra ya está confirmada." });
  });

  it("reintento con la misma clave: el mismo resultado, sin ejecutar nada", async () => {
    const { payloadHash } = await import("../../../../src/common/services/idempotency.service.js");
    prismaMock.tbl_purchase_status_history.findUnique.mockResolvedValue({
      psh_action: "confirm",
      pur_id: 4,
      psh_to_state: "CONFIRMED",
      psh_create_by: 1,
      psh_idempotency_hash: payloadHash({ purId: 4, action: "confirm" }),
    });
    await expect(service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY })).resolves.toMatchObject({ purId: 4, state: "CONFIRMED" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("si las líneas cambiaron entre la lectura y el bloqueo: 409 para reintentar", async () => {
    purchaseIs(storedPurchase({ tbl_purchase_lines: [storedLine({ prd_id: 8 })] }));
    await expect(service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 409, message: "La compra cambió mientras se procesaba. Intenta de nuevo." });
  });

  it("el costo por proveedor no retrocede con una factura más vieja", async () => {
    prismaMock.tbl_supplier_products.findFirst.mockResolvedValue({ spr_id: 1, spr_last_invoice_date: day("2026-12-01") });
    await service.confirmPurchase({ purId: 4, ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_supplier_products.update).not.toHaveBeenCalled();
  });
});

describe("purchases.service: anular", () => {
  const entry = { lot_id: 90, mov_quantity: 10, mov_unit_cost: D("1200"), pul_id: 50, tbl_inventory_lots: { lot_number: "L1", prd_id: 7 } };

  beforeEach(() => {
    prismaMock.tbl_purchases.findFirst.mockResolvedValue({ sup_id: 3, tbl_purchase_lines: [{ prd_id: 7 }] });
    purchaseIs(storedPurchase({ pur_state: "CONFIRMED" }));
    prismaMock.tbl_inventory_movements.findMany.mockImplementation(({ select }) => Promise.resolve(select.mov_quantity ? [entry] : [{ lot_id: 90 }]));
    prismaMock.tbl_inventory_serials.findFirst.mockResolvedValue(null);
    prismaMock.tbl_supplier_products.findFirst.mockResolvedValue({ spr_id: 1, pur_id: 4 });
    prismaMock.tbl_purchase_lines.findFirst.mockResolvedValue(null);
  });

  it("exige un motivo del catálogo, y la observación si es Otro", async () => {
    await expect(service.cancelPurchase({ purId: 4, trrId: 99, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.cancelPurchase({ purId: 4, trrId: 4, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "Explica el motivo de la anulación.",
    });
  });

  it("si ya salieron unidades del lote: 409 y no anula", async () => {
    prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([{ lot_id: 90, _sum: { mov_quantity: 4 } }]);
    await expect(service.cancelPurchase({ purId: 4, trrId: 1, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "No se puede anular: del lote L1 de 35 ya salieron unidades.",
    });
    expect(prismaMock.tbl_inventory_movements.createMany).not.toHaveBeenCalled();
    expect(prismaMock.tbl_purchases.update).not.toHaveBeenCalled();
  });

  it("bloquea compra → proveedor → producto → lote; saca las unidades y quita el costo que venía de ella", async () => {
    prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([{ lot_id: 90, _sum: { mov_quantity: 10 } }]);
    const result = await service.cancelPurchase({ purId: 4, trrId: 3, ctx, idempotencyKey: KEY });
    expect(result).toMatchObject({ state: "CANCELLED" });
    expect(lockedTables()).toEqual(["tbl_purchases", "tbl_suppliers", "tbl_products", "tbl_inventory_lots"]);
    expect(prismaMock.tbl_inventory_movements.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ lot_id: 90, mov_type: "PURCHASE_CANCEL", mov_quantity: -10, pur_id: 4 }),
    ]);
    expect(prismaMock.tbl_inventory_serials.updateMany.mock.calls[0][0].data).toMatchObject({ ser_state: "CANCELLED" });
    expect(prismaMock.tbl_supplier_products.deleteMany).toHaveBeenCalledWith({ where: { spr_id: 1 } });
    expect(prismaMock.tbl_purchase_status_history.create.mock.calls[0][0].data).toMatchObject({ psh_action: "cancel", trr_id: 3, psh_to_state: "CANCELLED" });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_operation: "ANULAR" });
  });

  it("anular un borrador: 409", async () => {
    purchaseIs(storedPurchase());
    prismaMock.tbl_inventory_movements.findMany.mockResolvedValue([]);
    await expect(service.cancelPurchase({ purId: 4, trrId: 1, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 409, message: "No se puede anular una compra borrador." });
  });
});

const NO_IDENTITY = { braId: null, brandName: null, labId: null, laboratoryName: null, sanitaryRegistration: null };

describe("purchases.service: costo propuesto", () => {
  it("lotes del producto: el último recibido primero; los cargados sin existencia también; sin los anulados por completo", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([
      { lot_id: 1, lot_number: "A1", lot_expiry_date: day("2027-05-31"), pur_id: 1, lot_create_at: new Date("2026-10-01T10:00:00Z") },
      {
        lot_id: 2,
        lot_number: "B2",
        lot_expiry_date: day("2028-01-31"),
        pur_id: 2,
        lot_create_at: new Date("2026-11-20T10:00:00Z"),
        bra_id: 2,
        lab_id: 3,
        lot_sanitary_registration: "INVIMA 2021DM-0023559",
        tbl_brands: { bra_name: "MARCA A" },
        tbl_laboratories: { lab_name: "LAB A" },
      },
      { lot_id: 3, lot_number: "MAL", lot_expiry_date: day("2028-01-31"), pur_id: 3, lot_create_at: new Date("2026-12-01T10:00:00Z") },
      { lot_id: 4, lot_number: "WORD", lot_expiry_date: day("2029-03-31"), pur_id: null, lot_create_at: new Date("2026-09-01T10:00:00Z") },
    ]);
    prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([
      { lot_id: 1, mov_type: "PURCHASE", _sum: { mov_quantity: 10 }, _max: { mov_create_at: new Date("2026-10-01T10:00:00Z") } },
      { lot_id: 2, mov_type: "PURCHASE", _sum: { mov_quantity: 5 }, _max: { mov_create_at: new Date("2026-11-20T10:00:00Z") } },
      { lot_id: 3, mov_type: "PURCHASE", _sum: { mov_quantity: 4 }, _max: { mov_create_at: new Date("2026-12-01T10:00:00Z") } },
      { lot_id: 3, mov_type: "PURCHASE_CANCEL", _sum: { mov_quantity: -4 }, _max: { mov_create_at: new Date("2026-12-01T11:00:00Z") } },
    ]);
    await expect(service.getProductLots({ prdId: 7 })).resolves.toEqual([
      { lotNumber: "B2", expiryDate: "2028-01-31", stock: 5, braId: 2, brandName: "MARCA A", labId: 3, laboratoryName: "LAB A", sanitaryRegistration: "INVIMA 2021DM-0023559" },
      { lotNumber: "A1", expiryDate: "2027-05-31", stock: 10, ...NO_IDENTITY },
      { lotNumber: "WORD", expiryDate: "2029-03-31", stock: 0, ...NO_IDENTITY },
    ]);
    expect(prismaMock.tbl_inventory_lots.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { prd_id: 7, lot_number_key: { not: "" } } }));
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([]);
    await expect(service.getProductLots({ prdId: 7 })).resolves.toEqual([]);
  });

  it("el último costo y descuento con ese proveedor; si no hay, el IVA del producto y sin descuento", async () => {
    prismaMock.tbl_supplier_products.findFirst.mockResolvedValue({ spr_last_unit_cost: D("1500"), spr_last_discount_percent: D("5"), spr_last_vat_rate: D("19"), spr_last_invoice_date: day("2026-10-01") });
    prismaMock.tbl_products.findUnique.mockResolvedValue({ prd_vat_rate: null });
    await expect(service.getSupplierProductCost({ supId: 3, prdId: 7 })).resolves.toEqual({ unitCost: "1500.00", discountPercent: "5.00", vatRate: "19.00", lastInvoiceDate: "2026-10-01", source: "SUPPLIER" });
    prismaMock.tbl_supplier_products.findFirst.mockResolvedValue(null);
    await expect(service.getSupplierProductCost({ supId: 3, prdId: 7 })).resolves.toMatchObject({ unitCost: null, discountPercent: "0.00", vatRate: "0.00", source: "NONE" });
  });
});

describe("siglas del número de factura del proveedor", () => {
  it("de la más reciente a la más antigua, con cuántas veces, hasta 4; sin sigla no cuenta", () => {
    expect(service.invoicePrefixes(["MEGAN-91", "MEGA-80", "1959", "mega 77", "FEVM-746-090", "FV.12", "A-1", "NQI-4"])).toEqual([
      { prefix: "MEGAN", count: 1 },
      { prefix: "MEGA", count: 2 },
      { prefix: "FEVM", count: 1 },
      { prefix: "FV", count: 1 },
    ]);
    expect(service.invoicePrefixes([])).toEqual([]);
  });

  it("consulta las últimas compras del proveedor", async () => {
    prismaMock.tbl_purchases.findMany.mockResolvedValue([{ pur_invoice_number: "FEPS-55676" }, { pur_invoice_number: "FEPS-55647" }]);
    expect(await service.getSupplierInvoicePrefixes({ supId: 70 })).toEqual([{ prefix: "FEPS", count: 2 }]);
    expect(prismaMock.tbl_purchases.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { sup_id: 70 }, take: 50 }));
  });
});
