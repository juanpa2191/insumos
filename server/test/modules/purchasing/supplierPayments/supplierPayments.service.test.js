import { jest } from "@jest/globals";
import sharp from "sharp";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/purchasing/supplierPayments/supplierPayments.service.js");
const attachments = await import("../../../../src/modules/purchasing/supplierPayments/paymentAttachments.service.js");
const guards = await import("../../../../src/modules/purchasing/supplierPayments/purchasePayments.js");
const { payloadHash } = await import("../../../../src/common/services/idempotency.service.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";
const locked = () => prismaMock.$queryRawUnsafe.mock.calls.map(([sql]) => sql.match(/FROM (\w+)/)[1]);
const purchase = (purId, extra = {}) => ({ pur_id: purId, sup_id: 8, pur_state: "CONFIRMED", sta_id: 1, pur_total: "1000.00", pur_invoice_number: `FE-${purId}`, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_supplier_payments.findUnique.mockResolvedValue(null);
  prismaMock.tbl_supplier_payment_status_history.findUnique.mockResolvedValue(null);
  prismaMock.tbl_supplier_payment_attachments.findUnique.mockResolvedValue(null);
  prismaMock.tbl_supplier_payment_invoices.findMany.mockResolvedValue([]);
});

describe("registrar un pago", () => {
  const input = (extra = {}) => ({
    supId: 8,
    date: "2026-12-15",
    method: "TRANSFER",
    reference: "998877",
    notes: "",
    invoices: [
      { purId: 5, amount: "1000.00" },
      { purId: 4, amount: "250.50" },
    ],
    ...extra,
  });
  const save = (extra) => service.saveSupplierPayment({ input: input(extra), ctx, idempotencyKey: KEY });

  beforeEach(() => {
    prismaMock.tbl_purchases.findMany.mockResolvedValue([purchase(4), purchase(5)]);
    prismaMock.tbl_supplier_payments.create.mockResolvedValue({ spm_id: 3 });
  });

  it("bloquea las compras, guarda la suma exacta, el reparto, la clave y la bitácora", async () => {
    await expect(save()).resolves.toEqual({ message: "Pago registrado.", spmId: 3, number: "PP-000003" });
    expect(locked()).toEqual(["tbl_purchases"]);
    const { data } = prismaMock.tbl_supplier_payments.create.mock.calls[0][0];
    expect(data).toMatchObject({ sup_id: 8, spm_method: "TRANSFER", spm_reference: "998877", spm_notes: null, spm_state: "REGISTERED", spm_create_by: 1, spm_idempotency_key: KEY });
    expect(data.spm_amount.toFixed(2)).toBe("1250.50");
    const rows = prismaMock.tbl_supplier_payment_invoices.createMany.mock.calls[0][0].data;
    expect(rows.map((row) => [row.spm_id, row.pur_id, row.spi_amount.toFixed(2)])).toEqual([[3, 5, "1000.00"], [3, 4, "250.50"]]);
    expect(prismaMock.tbl_audit_log.createMany).toHaveBeenCalled();
  });

  it("cuenta lo ya pagado: más que el saldo da 400 y no escribe", async () => {
    prismaMock.tbl_supplier_payment_invoices.findMany.mockResolvedValue([{ pur_id: 4, spm_id: 1, spi_amount: "800.00" }]);
    await expect(save()).rejects.toMatchObject({ statusCode: 400, message: "El pago supera el saldo de la factura FE-4: debe $200,00." });
    expect(prismaMock.tbl_supplier_payments.create).not.toHaveBeenCalled();
    expect(prismaMock.tbl_supplier_payment_invoices.findMany.mock.calls[0][0].where.tbl_supplier_payments).toEqual({ spm_state: "REGISTERED" });
  });

  it.each([
    ["de otro proveedor", [purchase(4), purchase(5, { sup_id: 9 })], "Todas las facturas del pago deben ser del mismo proveedor."],
    ["anulada", [purchase(4), purchase(5, { pur_state: "CANCELLED" })], "Una de las facturas ya no está disponible. Vuelve a elegir el proveedor."],
    ["eliminada", [purchase(4), purchase(5, { sta_id: 3 })], "Una de las facturas ya no está disponible. Vuelve a elegir el proveedor."],
    ["inexistente", [purchase(4)], "Una de las facturas ya no está disponible. Vuelve a elegir el proveedor."],
  ])("factura %s: 400", async (_name, rows, message) => {
    prismaMock.tbl_purchases.findMany.mockResolvedValue(rows);
    await expect(save()).rejects.toMatchObject({ statusCode: 400, message });
    expect(prismaMock.tbl_supplier_payments.create).not.toHaveBeenCalled();
  });

  it("fecha futura: 400 sin abrir la transacción", async () => {
    await expect(save({ date: "2999-01-01" })).rejects.toMatchObject({ statusCode: 400, message: "La fecha del pago no puede ser futura." });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("el reintento con la misma clave devuelve el mismo pago; con otros datos, 422", async () => {
    prismaMock.tbl_supplier_payments.findUnique.mockResolvedValue({ spm_id: 3, spm_create_by: 1, spm_idempotency_hash: payloadHash(input()) });
    await expect(save()).resolves.toMatchObject({ spmId: 3 });
    await expect(save({ reference: "otro" })).rejects.toMatchObject({ statusCode: 422 });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("anular un pago", () => {
  const cancel = (extra = {}) => service.cancelSupplierPayment({ spmId: 3, trrId: 28, observation: null, ctx, idempotencyKey: KEY, ...extra });

  it("bloquea el pago, cambia el estado y deja historial y bitácora", async () => {
    prismaMock.tbl_supplier_payments.findUnique.mockResolvedValue({ spm_state: "REGISTERED", spm_amount: "10.00", sta_id: 1 });
    await expect(cancel()).resolves.toMatchObject({ spmId: 3, state: "CANCELLED" });
    expect(locked()).toEqual(["tbl_supplier_payments"]);
    expect(prismaMock.tbl_supplier_payment_status_history.create.mock.calls[0][0].data).toMatchObject({ trr_id: 28, sph_to_state: "CANCELLED", sph_idempotency_key: KEY });
    expect(prismaMock.tbl_audit_log.createMany).toHaveBeenCalled();
  });

  it("motivo de otro ámbito u 'Otro' sin explicación: 400; ya anulado: 409; inexistente: 404", async () => {
    await expect(cancel({ trrId: 1 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(cancel({ trrId: 30 })).rejects.toMatchObject({ statusCode: 400, message: "Explica el motivo de la anulación." });
    await expect(cancel()).rejects.toMatchObject({ statusCode: 404 });
    prismaMock.tbl_supplier_payments.findUnique.mockResolvedValue({ spm_state: "CANCELLED", spm_amount: "10.00", sta_id: 1 });
    await expect(cancel()).rejects.toMatchObject({ statusCode: 409, message: "El pago ya está anulado." });
    expect(prismaMock.tbl_supplier_payments.update).not.toHaveBeenCalled();
  });
});

describe("protección de la compra", () => {
  const paid = [
    { pur_id: 4, spm_id: 1, spi_amount: "300.00" },
    { pur_id: 4, spm_id: 2, spi_amount: "200.00" },
  ];

  it("sin pagos, la compra se cambia, se elimina o se anula", async () => {
    await expect(guards.assertNoPayments(prismaMock, 4)).resolves.toBeUndefined();
    await expect(guards.assertPaymentsFit(prismaMock, { purId: 4, supplierChanged: true, total: "0" })).resolves.toBeUndefined();
  });

  it("con pagos: no se anula ni elimina, no cambia de proveedor ni baja de lo pagado", async () => {
    prismaMock.tbl_supplier_payment_invoices.findMany.mockResolvedValue(paid);
    await expect(guards.assertNoPayments(prismaMock, 4)).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("PP-000001, PP-000002") });
    const fit = (extra) => guards.assertPaymentsFit(prismaMock, { purId: 4, supplierChanged: false, total: "500.00", ...extra });
    await expect(fit()).resolves.toBeUndefined();
    await expect(fit({ supplierChanged: true })).rejects.toMatchObject({ statusCode: 409 });
    await expect(fit({ total: "499.99" })).rejects.toMatchObject({ statusCode: 409, message: "La compra ya tiene pagos por $500,00: su total no puede ser menor." });
  });
});

describe("soportes", () => {
  const PDF = Buffer.from("%PDF-1.7 soporte");
  const upload = (extra = {}) => attachments.uploadPaymentAttachment({ spmId: 3, name: "recibo.pdf", buffer: PDF, ctx, idempotencyKey: KEY, ...extra });

  beforeEach(() => {
    prismaMock.tbl_supplier_payments.findUnique.mockResolvedValue({ spm_state: "REGISTERED", sta_id: 1 });
    prismaMock.tbl_supplier_payment_attachments.count.mockResolvedValue(0);
    prismaMock.tbl_supplier_payment_attachments.create.mockResolvedValue({ spf_id: 7 });
  });

  it("guarda el PDF como llegó, con bitácora y sin los bytes en ella", async () => {
    await expect(upload()).resolves.toEqual({ message: "Soporte agregado.", spfId: 7, name: "recibo.pdf" });
    expect(prismaMock.tbl_supplier_payment_attachments.create.mock.calls[0][0].data).toMatchObject({ spm_id: 3, spf_mime: "application/pdf", spf_data: PDF, spf_idempotency_key: KEY });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0].aud_new_value).toBe(`recibo.pdf (${PDF.length} bytes)`);
  });

  it("reescribe la foto en JPEG de hasta 2.000 px y sin metadatos", async () => {
    const photo = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: "#888888" } })
      .withExif({ IFD0: { Copyright: "dato privado" } })
      .png()
      .toBuffer();
    const file = await attachments.prepareAttachment({ buffer: photo, name: "foto.png" });
    expect(file).toMatchObject({ spf_name: "foto.jpg", spf_mime: "image/jpeg" });
    const meta = await sharp(file.spf_data).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(["jpeg", 2000, 1000, undefined]);
  });

  it("rechaza otro tipo, una imagen dañada, un cuerpo vacío y más de 5 MB", async () => {
    const invalid = { statusCode: 400, message: "El soporte debe ser una foto (JPG o PNG) o un PDF." };
    await expect(upload({ buffer: Buffer.from("<html>") })).rejects.toMatchObject(invalid);
    await expect(upload({ buffer: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]) })).rejects.toMatchObject(invalid);
    await expect(upload({ buffer: {} })).rejects.toMatchObject(invalid);
    await expect(upload({ buffer: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]) })).rejects.toMatchObject({ statusCode: 400, message: "El soporte debe pesar máximo 5 MB." });
  });

  it("pago anulado o con 10 soportes: 409", async () => {
    prismaMock.tbl_supplier_payment_attachments.count.mockResolvedValue(10);
    await expect(upload()).rejects.toMatchObject({ statusCode: 409, message: "Un pago admite hasta 10 soportes." });
    prismaMock.tbl_supplier_payments.findUnique.mockResolvedValue({ spm_state: "CANCELLED", sta_id: 1 });
    await expect(upload()).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.tbl_supplier_payment_attachments.create).not.toHaveBeenCalled();
  });

  it("quitar es una eliminación lógica; el quitado o inexistente da 404", async () => {
    await expect(attachments.deletePaymentAttachment({ spfId: 7, ctx })).rejects.toMatchObject({ statusCode: 404 });
    prismaMock.tbl_supplier_payment_attachments.findUnique.mockResolvedValue({ spm_id: 3, spf_name: "recibo.pdf", sta_id: 1 });
    await expect(attachments.deletePaymentAttachment({ spfId: 7, ctx })).resolves.toEqual({ message: "Soporte quitado." });
    expect(prismaMock.tbl_supplier_payment_attachments.update.mock.calls[0][0].data).toMatchObject({ sta_id: 3, spf_delete_by: 1 });
    prismaMock.tbl_supplier_payment_attachments.findUnique.mockResolvedValue({ spm_id: 3, spf_name: "recibo.pdf", sta_id: 3 });
    await expect(attachments.deletePaymentAttachment({ spfId: 7, ctx })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("listado", () => {
  it("nunca lee los bytes de los soportes", async () => {
    prismaMock.tbl_supplier_payments.findMany.mockResolvedValue([]);
    prismaMock.tbl_supplier_payments.count.mockResolvedValue(0);
    prismaMock.tbl_supplier_payments.groupBy.mockResolvedValue([{ spm_state: "REGISTERED", _count: { _all: 2 } }]);
    const { stateCounts } = await service.paginationSupplierPayments({ support: "WITHOUT" });
    expect(stateCounts).toEqual({ REGISTERED: 2 });
    const query = prismaMock.tbl_supplier_payments.findMany.mock.calls[0][0];
    expect(query.select.tbl_supplier_payment_attachments.select.spf_data).toBeUndefined();
    expect(JSON.stringify(query.where)).toContain('"tbl_supplier_payment_attachments":{"none":{"sta_id":1}}');
  });
});
