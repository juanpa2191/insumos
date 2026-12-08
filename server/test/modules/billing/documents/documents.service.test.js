import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/billing/documents/documents.service.js");
const { renderChargeAccountPdf } = await import("../../../../src/modules/billing/documents/chargeAccountPdf.js");

const D = (value) => new Prisma.Decimal(value);
const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
const NOW = new Date("2026-12-02T15:00:00.000Z");

const saleLine = (overrides = {}) => ({
  sll_id: 70,
  prd_id: 35,
  lot_id: 90,
  sll_quantity: 10,
  sll_unit_price: D("5000"),
  sll_vat_rate: D("0"),
  sll_subtotal: D("50000"),
  sll_vat: D("0"),
  sll_total: D("50000"),
  tbl_products: {
    prd_code: "35",
    prd_name: "OMEPRAZOL SÓDICO PARA INYECCIÓN 40MG",
    prd_description: "POLVO LIOFILIZADO",
    // El producto tiene hoy otro registro y otro laboratorio: la cuenta imprime los del lote vendido.
    prd_sanitary_registration: "2019M-0000001-R1",
    prd_tracks_expiry: true,
    tbl_laboratories: { lab_name: "OTRO LABORATORIO" },
    tbl_brands: null,
  },
  tbl_inventory_lots: {
    lot_number: "NP-4102-A",
    lot_expiry_date: new Date("2026-05-30T00:00:00.000Z"),
    lot_sanitary_registration: "2023M-0021105",
    tbl_laboratories: { lab_name: "SEVEN PHARMA" },
    tbl_brands: null,
  },
  ...overrides,
});

const sale = (overrides = {}) => ({
  sal_id: 4,
  cus_id: 8,
  cad_id: 12,
  sal_state: "DISPATCHED",
  sta_id: 1,
  sal_subtotal: D("50000"),
  sal_vat: D("0"),
  sal_total: D("50000"),
  tbl_customers: {
    cus_document_number: "900123456",
    cus_check_digit: "7",
    cus_business_name: "CLÍNICA X",
    cus_phone: "604",
    cus_contact_name: "ANA",
    tbl_identity_document_types: { idt_key: "NIT" },
  },
  tbl_customer_addresses: { cad_address: "CALLE 1", tbl_municipalities: { mun_name: "MEDELLÍN", tbl_departments: { dep_name: "ANTIOQUIA" } } },
  tbl_sale_lines: [saleLine()],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_billing_document_history.findUnique.mockResolvedValue(null);
  prismaMock.tbl_sales.findUnique.mockResolvedValue(sale());
  prismaMock.tbl_billing_documents.findFirst.mockResolvedValue(null);
  prismaMock.tbl_settings.findMany.mockResolvedValue([]);
  prismaMock.tbl_billing_documents.aggregate.mockResolvedValue({ _max: { bdo_number: null } });
  prismaMock.tbl_billing_documents.create.mockResolvedValue({ bdo_id: 1 });
});

describe("issueChargeAccount", () => {
  it("emite la primera cuenta con el número de Parámetros, copia la venta y bloquea VENTA → PARAMETRO", async () => {
    const result = await service.issueChargeAccount({ salId: 4, ctx, idempotencyKey: KEY, now: NOW });
    expect(result).toEqual({ message: "Cuenta de cobro emitida.", bdoId: 1, number: 6325, numberText: "CC-6325", salId: 4, state: "ISSUED" });

    const locks = prismaMock.$queryRawUnsafe.mock.calls.map((c) => c[0]);
    expect(locks[0]).toMatch(/tbl_sales .*FOR UPDATE/);
    expect(locks[1]).toMatch(/tbl_settings .*FOR UPDATE/);

    const data = prismaMock.tbl_billing_documents.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      bdo_type: "CHARGE_ACCOUNT",
      bdo_number: 6325,
      sal_id: 4,
      cad_id: 12,
      bdo_state: "ISSUED",
      bdo_issue_date: new Date("2026-12-02T00:00:00.000Z"),
      bdo_due_date: new Date("2026-12-09T00:00:00.000Z"),
      bdo_total: D("50000"),
    });
    expect(data.bdo_customer_snapshot).toMatchObject({ document: "900.123.456-7", businessName: "CLÍNICA X", address: "CALLE 1, MEDELLÍN, ANTIOQUIA" });
    expect(data.bdo_issuer_snapshot).toMatchObject({ COMPANY_NIT: "85.469.217-4", PAYMENT_TERM_DAYS: "7" });
    expect(data.tbl_billing_document_lines.create).toEqual([
      expect.objectContaining({
        bdl_order: 1,
        sll_id: 70,
        bdl_item_code: "35",
        bdl_name: "OMEPRAZOL SÓDICO PARA INYECCIÓN 40MG",
        bdl_description: "VENCIMIENTO 30.MAY.2026. LOTE NP-4102-A. LABORATORIO SEVEN PHARMA. REG INVIMA 2023M-0021105.",
        bdl_quantity: 10,
      }),
    ]);
    expect(prismaMock.tbl_billing_document_history.create.mock.calls[0][0].data).toMatchObject({
      bdo_id: 1,
      bdh_action: "issue",
      bdh_from_state: null,
      bdh_to_state: "ISSUED",
      bdh_idempotency_key: KEY,
    });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_entity: "DOCUMENTO_COBRO", aud_operation: "EMITIR" });
  });

  it("la siguiente: el último emitido + 1", async () => {
    prismaMock.tbl_billing_documents.aggregate.mockResolvedValue({ _max: { bdo_number: 6330 } });
    await expect(service.issueChargeAccount({ salId: 4, ctx, idempotencyKey: KEY, now: NOW })).resolves.toMatchObject({ number: 6331 });
  });

  it("una venta con cuenta vigente: 409 que nombra las dos", async () => {
    prismaMock.tbl_billing_documents.findFirst.mockResolvedValue({ bdo_id: 1, bdo_type: "CHARGE_ACCOUNT", bdo_number: 6325, bdo_state: "ISSUED" });
    await expect(service.issueChargeAccount({ salId: 4, ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({
      statusCode: 409,
      message: "La venta V-000004 ya tiene la cuenta de cobro CC-6325.",
    });
    expect(prismaMock.tbl_billing_documents.create).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "CANCELLED"])("una venta %s: 409", async (state) => {
    prismaMock.tbl_sales.findUnique.mockResolvedValue(sale({ sal_state: state }));
    await expect(service.issueChargeAccount({ salId: 4, ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("falta un dato obligatorio de la empresa: 400 que dice cuál", async () => {
    prismaMock.tbl_settings.findMany.mockResolvedValue([{ set_key: "COMPANY_NIT", set_value: "" }]);
    await expect(service.issueChargeAccount({ salId: 4, ctx, idempotencyKey: KEY, now: NOW })).rejects.toMatchObject({
      statusCode: 400,
      message: 'Falta "NIT del emisor" en Parámetros: complétalo antes de emitir.',
    });
  });

  it("el reintento con la misma clave devuelve la cuenta ya emitida sin crear otra", async () => {
    prismaMock.tbl_billing_document_history.findUnique.mockResolvedValue({
      bdo_id: 1,
      bdh_action: "issue",
      bdh_to_state: "ISSUED",
      bdh_create_by: 1,
      bdh_idempotency_hash: (await import("../../../../src/common/services/idempotency.service.js")).payloadHash({ salId: 4, action: "issue" }),
    });
    prismaMock.tbl_billing_documents.findUnique.mockResolvedValue({ bdo_type: "CHARGE_ACCOUNT", bdo_number: 6325, sal_id: 4 });
    await expect(service.issueChargeAccount({ salId: 4, ctx, idempotencyKey: KEY, now: NOW })).resolves.toMatchObject({ bdoId: 1, numberText: "CC-6325" });
    expect(prismaMock.tbl_billing_documents.create).not.toHaveBeenCalled();
  });
});

describe("cancelDocument", () => {
  beforeEach(() => {
    prismaMock.tbl_billing_documents.findFirst.mockResolvedValue({ bdo_type: "CHARGE_ACCOUNT" });
    prismaMock.tbl_billing_documents.findUnique.mockResolvedValue({ bdo_id: 1, bdo_type: "CHARGE_ACCOUNT", bdo_number: 6325, bdo_state: "ISSUED", sta_id: 1 });
    prismaMock.tbl_billing_documents.findMany.mockResolvedValue([]);
  });

  it("anula con motivo, bloqueando el documento", async () => {
    await expect(service.cancelDocument({ bdoId: 1, trrId: 10, observation: null, ctx, idempotencyKey: KEY })).resolves.toMatchObject({ state: "CANCELLED", numberText: "CC-6325" });
    expect(prismaMock.$queryRawUnsafe.mock.calls[0][0]).toMatch(/tbl_billing_documents .*FOR UPDATE/);
    expect(prismaMock.tbl_billing_documents.update.mock.calls[0][0].data).toEqual({ bdo_state: "CANCELLED", bdo_update_by: 1 });
    expect(prismaMock.tbl_billing_document_history.create.mock.calls[0][0].data).toMatchObject({ bdh_action: "cancel", trr_id: 10, bdh_from_state: "ISSUED" });
  });

  it("un motivo de ventas, o 'Otro' sin explicar: 400", async () => {
    await expect(service.cancelDocument({ bdoId: 1, trrId: 7, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.cancelDocument({ bdoId: 1, trrId: 12, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "Explica el motivo de la anulación.",
    });
  });

  it("con notas vivas no se anula: 409 que las nombra (N10)", async () => {
    prismaMock.tbl_billing_documents.findMany.mockResolvedValue([
      { bdo_type: "CREDIT_NOTE", bdo_number: 1 },
      { bdo_type: "DEBIT_NOTE", bdo_number: null },
    ]);
    await expect(service.cancelDocument({ bdoId: 1, trrId: 10, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Primero anula o elimina las notas de la cuenta: NC-1, Nota débito (borrador).",
    });
    expect(prismaMock.tbl_billing_documents.update).not.toHaveBeenCalled();
  });

  it("una ya anulada: 409", async () => {
    prismaMock.tbl_billing_documents.findUnique.mockResolvedValue({ bdo_id: 1, bdo_type: "CHARGE_ACCOUNT", bdo_number: 6325, bdo_state: "CANCELLED", sta_id: 1 });
    await expect(service.cancelDocument({ bdoId: 1, trrId: 10, observation: null, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "La cuenta de cobro ya está anulada.",
    });
  });
});

describe("PDF de la cuenta de cobro", () => {
  const document = (lineCount, state = "ISSUED") => ({
    number: 6325,
    numberText: "CC-6325",
    state,
    issueDate: "2026-12-02",
    total: "434100.00",
    issuer: { COMPANY_NIT: "85.469.217-4", COMPANY_ISSUER_NAME: "EMISOR", PAYMENT_TERM_DAYS: "7", CHARGE_ACCOUNT_LEGAL_TEXT: "TEXTO LEGAL." },
    customer: { document: "900.123.456-7", businessName: "CLÍNICA X" },
    lines: Array.from({ length: lineCount }, (_, i) => ({
      itemCode: `${i + 1}`,
      name: "JERINGA ESTÉRIL HIPODÉRMICA",
      description: "AGUJA 23G X 1” (AGUJA AZUL). CAJA X 100 UNIDADES. MARCA ZIBOJECT. LOTE 2024-0325. VENCIMIENTO 24.03.2029. REG INVIMA 2018DM-0019166.",
      quantity: 2,
      unitPrice: "26000.00",
      subtotal: "52000.00",
    })),
  });
  const images = { logo: null, signature: null, paymentQr: null };
  const pageCount = (buffer) => (buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;

  it("una cuenta corta cabe en una página", async () => {
    const buffer = await renderChargeAccountPdf({ document: document(2), images });
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(pageCount(buffer)).toBe(1);
  });

  it.each(["CREDIT_NOTE", "DEBIT_NOTE"])("una %s sale con el mismo diseño y la cuenta que corrige (N13)", async (type) => {
    const note = { ...document(1), type, number: 1, numberText: "NC-1", parent: { numberText: "CC-6325", issueDate: "2026-12-02" }, reasonName: "Descuento comercial", observation: null };
    const buffer = await renderChargeAccountPdf({ document: note, images });
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(pageCount(buffer)).toBe(1);
  });

  it("con muchas líneas pasa a otra página (encabezado y pie repetidos)", async () => {
    const buffer = await renderChargeAccountPdf({ document: document(20), images });
    expect(pageCount(buffer)).toBeGreaterThanOrEqual(2);
  });

  it("una imagen dañada no impide el documento, y una anulada también se genera", async () => {
    const buffer = await renderChargeAccountPdf({ document: document(1, "CANCELLED"), images: { logo: Buffer.from("no es imagen"), signature: null, paymentQr: null } });
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("paginationDocuments", () => {
  it("ordena por la lista blanca: número descendente por defecto, y un campo desconocido cae al número", async () => {
    prismaMock.tbl_billing_documents.findMany.mockResolvedValue([]);
    prismaMock.tbl_billing_documents.count.mockResolvedValue(0);
    prismaMock.tbl_billing_documents.groupBy.mockResolvedValue([{ bdo_state: "ISSUED", _count: { _all: 2 } }]);
    const result = await service.paginationDocuments({ first: 0, rows: 10 });
    expect(prismaMock.tbl_billing_documents.findMany.mock.calls[0][0].orderBy).toEqual([{ bdo_number: "desc" }, { bdo_id: "desc" }]);
    expect(result.stateCounts).toEqual({ ISSUED: 2 });
    await service.paginationDocuments({ first: 0, rows: 10, sortField: "bdo_total; DROP", sortOrder: 1 });
    expect(prismaMock.tbl_billing_documents.findMany.mock.calls[1][0].orderBy).toEqual([{ bdo_number: "asc" }, { bdo_id: "asc" }]);
  });
});
