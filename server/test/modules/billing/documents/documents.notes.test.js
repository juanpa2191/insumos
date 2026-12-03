// Notas crédito y débito (docs/specs/DESGLOSE_COBRO_ETAPA2.md): borrador, emisión con devolución al
// inventario, tope de la nota crédito, devoluciones y anulación.
import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const notifyLowStockCrossings = jest.fn();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../../src/modules/inventory/stock/stockAlerts.js", () => ({
  notifyLowStockCrossings,
  removedByProduct: (items) => new Map(items.map((i) => [i.prdId, i.quantity])),
}));
const service = await import("../../../../src/modules/billing/documents/documents.service.js");

const D = (value) => new Prisma.Decimal(value);
const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
const NOW = new Date("2026-12-02T15:00:00.000Z");

const accountLine = (overrides = {}) => ({
  bdl_id: 1,
  bdl_order: 1,
  sll_id: 70,
  prd_id: 35,
  lot_id: 90,
  bdl_item_code: "35",
  bdl_name: "OMEPRAZOL",
  bdl_description: "LOTE NP-1.",
  bdl_quantity: 10,
  bdl_unit_price: D("5000"),
  bdl_vat_rate: D("0"),
  ...overrides,
});

const account = (overrides = {}) => ({
  bdo_id: 1,
  bdo_type: "CHARGE_ACCOUNT",
  bdo_number: 6325,
  bdo_state: "ISSUED",
  sta_id: 1,
  cus_id: 8,
  cad_id: 12,
  bdo_total: D("50000"),
  bdo_customer_snapshot: { businessName: "CLÍNICA X" },
  tbl_billing_document_lines: [accountLine()],
  other_tbl_billing_documents: [],
  ...overrides,
});

const noteLine = (overrides = {}) => ({
  bdl_id: 21,
  sll_id: 70,
  prd_id: 35,
  lot_id: 90,
  bdl_item_code: "35",
  bdl_concept: null,
  bdl_restock: true,
  bdl_quantity: 3,
  bdl_unit_price: D("5000"),
  bdl_total: D("15000"),
  tbl_billing_line_serials: [],
  tbl_sale_lines: { sll_unit_cost: D("3000") },
  ...overrides,
});

const note = (overrides = {}) => ({
  bdo_id: 2,
  bdo_type: "CREDIT_NOTE",
  bdo_number: null,
  bdo_state: "DRAFT",
  sta_id: 1,
  bdo_parent_id: 1,
  bdo_credit_kind: "RETURN",
  trr_id: 13,
  bdo_reason_observation: null,
  bdo_total: D("15000"),
  tbl_billing_document_lines: [noteLine()],
  ...overrides,
});

let rows;

beforeEach(() => {
  jest.clearAllMocks();
  rows = { 1: account(), 2: note() };
  prismaMock.tbl_billing_documents.findUnique.mockImplementation(({ where }) => Promise.resolve(rows[where.bdo_id] ?? null));
  prismaMock.tbl_billing_documents.findFirst.mockImplementation(({ where }) => Promise.resolve(rows[where.bdo_id] ? { bdo_type: rows[where.bdo_id].bdo_type } : null));
  prismaMock.tbl_billing_documents.create.mockResolvedValue({ bdo_id: 2 });
  prismaMock.tbl_billing_documents.aggregate.mockResolvedValue({ _max: { bdo_number: null } });
  prismaMock.tbl_billing_document_history.findUnique.mockResolvedValue(null);
  prismaMock.tbl_billing_document_lines.findMany.mockResolvedValue([]);
  prismaMock.tbl_sale_line_serials.findMany.mockResolvedValue([]);
  prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([{ lot_id: 90, lot_number: "NP-1" }]);
  prismaMock.tbl_inventory_serials.findMany.mockResolvedValue([]);
  prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([{ lot_id: 90, _sum: { mov_quantity: 3 } }]);
  prismaMock.tbl_settings.findMany.mockResolvedValue([]);
  notifyLowStockCrossings.mockResolvedValue([]);
});

const valueInput = (amount = "20000") => ({ parentId: 1, type: "CREDIT_NOTE", creditKind: "VALUE", trrId: 15, observation: null, lines: [{ concept: "Descuento", amount }] });

describe("saveNote", () => {
  it("crea el borrador de una nota crédito de solo valor bajo el bloqueo de la cuenta, sin número", async () => {
    const result = await service.saveNote({ input: valueInput(), ctx, idempotencyKey: KEY, now: NOW });
    expect(result).toEqual({ message: "Nota crédito guardada en borrador.", bdoId: 2, numberText: "Nota crédito (borrador)", state: "DRAFT", total: "20000.00" });
    expect(prismaMock.$queryRawUnsafe.mock.calls[0][0]).toMatch(/tbl_billing_documents .*FOR UPDATE/);
    const data = prismaMock.tbl_billing_documents.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ bdo_type: "CREDIT_NOTE", bdo_parent_id: 1, cus_id: 8, cad_id: 12, bdo_state: "DRAFT", bdo_credit_kind: "VALUE", trr_id: 15 });
    expect(data.bdo_number).toBeUndefined();
    expect(data.bdo_total.toFixed(2)).toBe("20000.00");
    expect(prismaMock.tbl_billing_document_history.create.mock.calls[0][0].data).toMatchObject({ bdh_action: "create", bdh_to_state: "DRAFT", bdh_idempotency_key: KEY });
    expect(prismaMock.tbl_inventory_movements.createMany).not.toHaveBeenCalled();
  });

  it("la nota crédito no supera el neto de la cuenta: cuenta + débitos − créditos emitidos (INV-B5)", async () => {
    rows[1] = account({ other_tbl_billing_documents: [{ bdo_id: 5, bdo_type: "CREDIT_NOTE", bdo_state: "ISSUED", bdo_total: D("40000") }] });
    await expect(service.saveNote({ input: valueInput("10000.01"), ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({
      statusCode: 400,
      message: "La nota supera lo facturado en la cuenta CC-6325 ($ 10.000,00).",
    });
  });

  it("una nota débito no tiene tope ni clase", async () => {
    const input = { parentId: 1, type: "DEBIT_NOTE", creditKind: "VALUE", trrId: 18, observation: null, lines: [{ concept: "Flete", amount: "90000" }] };
    await service.saveNote({ input, ctx, idempotencyKey: KEY, now: NOW });
    expect(prismaMock.tbl_billing_documents.create.mock.calls[0][0].data).toMatchObject({ bdo_type: "DEBIT_NOTE", bdo_credit_kind: null });
  });

  it("una cuenta anulada no admite notas: 409; un motivo de otro tipo: 400", async () => {
    rows[1] = account({ bdo_state: "CANCELLED" });
    await expect(service.saveNote({ input: valueInput(), ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.saveNote({ input: { ...valueInput(), trrId: 18 }, ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({
      statusCode: 400,
      message: "Elige el motivo de la nota.",
    });
  });

  it("devolver más de lo que queda por devolver: 400 (INV-B6)", async () => {
    prismaMock.tbl_billing_document_lines.findMany.mockResolvedValue([{ sll_id: 70, bdl_quantity: 8, tbl_billing_line_serials: [] }]);
    const input = { parentId: 1, type: "CREDIT_NOTE", creditKind: "RETURN", trrId: 13, observation: null, lines: [{ sllId: 70, quantity: 3 }] };
    await expect(service.saveNote({ input, ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({
      statusCode: 400,
      message: "De 35, lote NP-1, se despacharon 10 y ya se devolvieron 8.",
    });
  });

  it("editar una nota emitida: 409", async () => {
    rows[2] = note({ bdo_state: "ISSUED", bdo_number: 1 });
    const input = { parentId: 1, type: "CREDIT_NOTE", creditKind: "RETURN", trrId: 13, observation: null, lines: [{ sllId: 70, quantity: 1 }] };
    await expect(service.saveNote({ bdoId: 2, input, ctx, now: NOW })).rejects.toMatchObject({ statusCode: 409, message: "Solo se edita una nota crédito en borrador." });
  });
});

describe("issueNote", () => {
  it("emite NC-1: bloquea cuenta y nota → producto → lote → parámetro, y devuelve al lote solo lo que vuelve a existencias", async () => {
    rows[2] = note({
      bdo_total: D("20000"),
      tbl_billing_document_lines: [noteLine(), noteLine({ bdl_id: 22, sll_id: 71, prd_id: 36, lot_id: 91, bdl_item_code: "36", bdl_restock: false, bdl_quantity: 1 })],
    });
    rows[1] = account({ tbl_billing_document_lines: [accountLine(), accountLine({ bdl_id: 2, sll_id: 71, prd_id: 36, lot_id: 91, bdl_item_code: "36" })] });
    const result = await service.issueNote({ bdoId: 2, ctx, idempotencyKey: KEY, now: NOW });
    expect(result).toEqual({ message: "Nota crédito emitida.", bdoId: 2, number: 1, numberText: "NC-1", state: "ISSUED" });

    const locks = prismaMock.$queryRawUnsafe.mock.calls.map((c) => c[0]);
    expect(locks[0]).toMatch(/tbl_billing_documents .*FOR UPDATE/);
    expect(locks[1]).toMatch(/tbl_products .*FOR UPDATE/);
    expect(locks[2]).toMatch(/tbl_inventory_lots .*FOR UPDATE/);
    expect(locks[3]).toMatch(/tbl_settings .*FOR UPDATE/);

    const update = prismaMock.tbl_billing_documents.update.mock.calls[0][0].data;
    expect(update).toMatchObject({ bdo_number: 1, bdo_state: "ISSUED", bdo_due_date: null, bdo_customer_snapshot: { businessName: "CLÍNICA X" } });
    expect(update.bdo_total.toFixed(2)).toBe("20000.00");
    expect(prismaMock.tbl_inventory_movements.createMany.mock.calls[0][0].data).toEqual([
      { lot_id: 90, mov_type: "RETURN", mov_quantity: 3, mov_unit_cost: D("3000"), bdo_id: 2, bdl_id: 21, mov_create_by: 1 },
    ]);
    expect(prismaMock.tbl_billing_document_history.create.mock.calls[0][0].data).toMatchObject({ bdh_action: "issue", bdh_from_state: "DRAFT", bdh_to_state: "ISSUED" });
  });

  it("una nota débito vence a la fecha + plazo y toma su propio consecutivo", async () => {
    rows[2] = note({
      bdo_type: "DEBIT_NOTE",
      bdo_credit_kind: null,
      trr_id: 18,
      tbl_billing_document_lines: [noteLine({ sll_id: null, prd_id: null, lot_id: null, bdl_restock: null, bdl_concept: "Flete", bdl_quantity: 1, bdl_unit_price: D("90000") })],
    });
    prismaMock.tbl_billing_documents.aggregate.mockResolvedValue({ _max: { bdo_number: 4 } });
    await expect(service.issueNote({ bdoId: 2, ctx, idempotencyKey: KEY, now: NOW })).resolves.toMatchObject({ numberText: "ND-5" });
    expect(prismaMock.tbl_billing_documents.aggregate.mock.calls[0][0].where).toEqual({ bdo_type: "DEBIT_NOTE" });
    expect(prismaMock.tbl_billing_documents.update.mock.calls[0][0].data.bdo_due_date).toEqual(new Date("2026-12-09T00:00:00.000Z"));
    expect(prismaMock.tbl_inventory_movements.createMany).not.toHaveBeenCalled();
  });

  it("si mientras tanto otra nota devolvió las unidades, no emite: 400", async () => {
    prismaMock.tbl_billing_document_lines.findMany.mockResolvedValue([{ sll_id: 70, bdl_quantity: 9, tbl_billing_line_serials: [] }]);
    await expect(service.issueNote({ bdoId: 2, ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.tbl_billing_documents.update).not.toHaveBeenCalled();
  });

  it("un serial devuelto que ya no está vendido: 409", async () => {
    rows[2] = note({ tbl_billing_document_lines: [noteLine({ bdl_quantity: 1, tbl_billing_line_serials: [{ ser_id: 5 }] })] });
    prismaMock.tbl_sale_line_serials.findMany.mockResolvedValue([{ sll_id: 70, ser_id: 5, tbl_inventory_serials: { ser_serial: "S5" } }]);
    prismaMock.tbl_inventory_serials.findMany.mockResolvedValue([{ ser_id: 5, ser_serial: "S5", ser_state: "IN_STOCK" }]);
    await expect(service.issueNote({ bdoId: 2, ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({
      statusCode: 409,
      message: "El serial S5 ya no está vendido: no se puede devolver.",
    });
  });
});

describe("anular y eliminar notas", () => {
  beforeEach(() => {
    rows[2] = note({ bdo_state: "ISSUED", bdo_number: 1 });
  });

  it("anular la nota con devolución saca otra vez la mercancía y avisa si cruza el mínimo", async () => {
    notifyLowStockCrossings.mockResolvedValue([]);
    await expect(service.cancelDocument({ bdoId: 2, trrId: 21, observation: null, ctx, idempotencyKey: KEY })).resolves.toMatchObject({
      message: "Nota crédito anulada.",
      numberText: "NC-1",
      state: "CANCELLED",
    });
    expect(prismaMock.tbl_inventory_movements.createMany.mock.calls[0][0].data).toEqual([
      { lot_id: 90, mov_type: "RETURN_CANCEL", mov_quantity: -3, mov_unit_cost: D("3000"), bdo_id: 2, bdl_id: 21, mov_create_by: 1 },
    ]);
    expect(notifyLowStockCrossings.mock.calls[0][1]).toEqual(new Map([[35, 3]]));
  });

  it("si la mercancía devuelta ya salió otra vez: 409 por existencia (INV-I1)", async () => {
    prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([{ lot_id: 90, _sum: { mov_quantity: 1 } }]);
    await expect(service.cancelDocument({ bdoId: 2, trrId: 21, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "No se puede anular: del lote NP-1 de 35 ya salieron unidades.",
    });
  });

  it("el motivo de anular una nota es del ámbito de las notas: 400 con uno de la cuenta", async () => {
    await expect(service.cancelDocument({ bdoId: 2, trrId: 10, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("eliminar: solo el borrador", async () => {
    await expect(service.deleteNote({ bdoId: 2, ctx })).rejects.toMatchObject({ statusCode: 409, message: "Solo se elimina una nota crédito en borrador." });
    rows[2] = note();
    await expect(service.deleteNote({ bdoId: 2, ctx })).resolves.toMatchObject({ message: "Borrador eliminado." });
    expect(prismaMock.tbl_billing_documents.update.mock.calls[0][0].data).toMatchObject({ sta_id: 3, bdo_delete_by: 1 });
  });

  it("un borrador no tiene PDF: 409", async () => {
    prismaMock.tbl_billing_documents.findFirst.mockResolvedValue({ ...note(), tbl_billing_document_history: [], other_tbl_billing_documents: [], tbl_billing_documents: null });
    await expect(service.getDocumentPdf(2)).rejects.toMatchObject({ statusCode: 409 });
  });
});
