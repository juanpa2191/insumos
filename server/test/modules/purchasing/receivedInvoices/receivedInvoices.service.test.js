import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";
import { invoiceXml } from "../../../helpers/invoice.fixtures.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/purchasing/receivedInvoices/receivedInvoices.service.js");
const { payloadHash } = await import("../../../../src/common/services/idempotency.service.js");
const { invoiceParts } = await import("../../../../src/modules/purchasing/receivedInvoices/invoiceMailbox.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";
const locked = () => prismaMock.$queryRawUnsafe.mock.calls.map(([sql]) => sql.match(/FROM (\w+)/)[1]);
const row = (extra = {}) => ({ rin_state: "PENDING", pur_id: null, sta_id: 1, tbl_purchases: null, ...extra });
const purchase = (extra = {}) => ({ pur_id: 4, pur_state: "DRAFT", sta_id: 1, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_received_invoice_status_history.findUnique.mockResolvedValue(null);
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
});

describe("descartar", () => {
  const discard = (extra = {}) => service.discardReceivedInvoice({ rinId: 3, trrId: 24, observation: null, ctx, idempotencyKey: KEY, ...extra });

  it("bloquea la factura, cambia el estado y deja historial con la clave y bitácora", async () => {
    prismaMock.tbl_received_invoices.findUnique.mockResolvedValue(row());
    await expect(discard()).resolves.toEqual({ message: "Factura descartada.", rinId: 3, state: "DISCARDED" });
    expect(locked()).toEqual(["tbl_received_invoices"]);
    expect(prismaMock.tbl_received_invoices.update.mock.calls[0][0].data).toEqual({ rin_state: "DISCARDED", pur_id: null, rin_update_by: 1 });
    expect(prismaMock.tbl_received_invoice_status_history.create.mock.calls[0][0].data).toMatchObject({ rsh_action: "discard", trr_id: 24, rsh_idempotency_key: KEY });
    expect(prismaMock.tbl_audit_log.createMany).toHaveBeenCalled();
  });

  it("motivo de otro ámbito, u 'Otro' sin explicación: 400", async () => {
    await expect(discard({ trrId: 1 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(discard({ trrId: 27 })).rejects.toMatchObject({ statusCode: 400, message: "Explica por qué descartas la factura." });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("ya registrada: 409; inexistente: 404", async () => {
    prismaMock.tbl_received_invoices.findUnique.mockResolvedValue(row({ rin_state: "REGISTERED", pur_id: 4, tbl_purchases: purchase() }));
    await expect(discard()).rejects.toMatchObject({ statusCode: 409, message: "La factura ya está registrada." });
    prismaMock.tbl_received_invoices.findUnique.mockResolvedValue(null);
    await expect(discard()).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.tbl_received_invoices.update).not.toHaveBeenCalled();
  });

  it("el reintento con la misma clave devuelve lo mismo sin escribir", async () => {
    prismaMock.tbl_received_invoice_status_history.findUnique.mockResolvedValue({
      rin_id: 3,
      rsh_action: "discard",
      rsh_to_state: "DISCARDED",
      rsh_create_by: 1,
      rsh_idempotency_hash: payloadHash({ rinId: 3, action: "discard", trrId: 24, observation: null }),
    });
    await expect(discard()).resolves.toEqual({ message: "Factura descartada.", rinId: 3, state: "DISCARDED" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("reabrir", () => {
  const reopen = () => service.reopenReceivedInvoice({ rinId: 3, observation: null, ctx, idempotencyKey: KEY });

  it("una descartada vuelve a Por verificar", async () => {
    prismaMock.tbl_received_invoices.findUnique.mockResolvedValue(row({ rin_state: "DISCARDED" }));
    await expect(reopen()).resolves.toMatchObject({ state: "PENDING" });
    expect(locked()).toEqual(["tbl_received_invoices"]);
  });

  it.each([
    ["anulada", purchase({ pur_state: "CANCELLED" })],
    ["eliminada", purchase({ sta_id: 3 })],
  ])("una registrada con la compra %s: bloquea las dos y suelta la compra", async (_name, gone) => {
    prismaMock.tbl_received_invoices.findUnique.mockResolvedValue(row({ rin_state: "REGISTERED", pur_id: 4, tbl_purchases: gone }));
    await expect(reopen()).resolves.toMatchObject({ state: "PENDING" });
    expect(locked()).toEqual(["tbl_received_invoices", "tbl_purchases"]);
    expect(prismaMock.tbl_received_invoices.update.mock.calls[0][0].data.pur_id).toBeNull();
  });

  it("con la compra viva: 409 con su número", async () => {
    prismaMock.tbl_received_invoices.findUnique.mockResolvedValue(row({ rin_state: "REGISTERED", pur_id: 4, tbl_purchases: purchase({ pur_state: "CONFIRMED" }) }));
    await expect(reopen()).rejects.toMatchObject({ statusCode: 409, message: "La factura ya es la compra C-000004: elimínala o anúlala primero." });
    expect(prismaMock.tbl_received_invoices.update).not.toHaveBeenCalled();
  });
});

describe("listado y propuesta", () => {
  const stored = (extra = {}) => ({
    rin_id: 3,
    rin_supplier_nit: "900304556",
    rin_supplier_name: "MEDICAL SUPPLIES S.A.S.",
    rin_invoice_number: "FE-1",
    rin_issue_date: new Date("2027-01-15T00:00:00.000Z"),
    rin_total: "30000.00",
    rin_line_count: 1,
    rin_state: "PENDING",
    tbl_purchases: null,
    ...extra,
  });

  beforeEach(() => {
    prismaMock.tbl_received_invoices.count.mockResolvedValue(1);
    prismaMock.tbl_received_invoices.groupBy.mockResolvedValue([{ rin_state: "PENDING", _count: { _all: 1 } }]);
    prismaMock.tbl_purchases.findMany.mockResolvedValue([]);
    prismaMock.tbl_suppliers.findMany.mockResolvedValue([{ sup_id: 8, sup_document_number: "900304556", sup_check_digit: "3", sup_business_name: "MEDICAL" }]);
  });

  it("reconoce al proveedor, señala la registrada a mano y no trae el XML", async () => {
    prismaMock.tbl_received_invoices.findMany.mockResolvedValue([stored()]);
    prismaMock.tbl_purchases.findMany.mockResolvedValue([{ pur_id: 9, sup_id: 8, pur_invoice_number: "FE-1" }]);
    const { results, stateCounts } = await service.paginationReceivedInvoices({ state: "PENDING", supplier: "900.304" });
    expect(stateCounts).toEqual({ PENDING: 1 });
    expect(results[0]).toMatchObject({ supplierName: "MEDICAL", supplierRegistered: true, existingPurchase: "C-000009", issueDate: "2027-01-15", total: "30000.00", allowedActions: ["register", "discard"] });
    const query = prismaMock.tbl_received_invoices.findMany.mock.calls[0][0];
    expect(query.select.rin_xml).toBeUndefined();
    expect(JSON.stringify(query.where)).toContain('"rin_supplier_nit":{"contains":"900304"}');
  });

  it("proveedor sin registrar y factura registrada con compra viva: sin acciones", async () => {
    prismaMock.tbl_suppliers.findMany.mockResolvedValue([]);
    prismaMock.tbl_received_invoices.findMany.mockResolvedValue([stored({ rin_state: "REGISTERED", tbl_purchases: purchase() })]);
    const { results } = await service.paginationReceivedInvoices({});
    expect(results[0]).toMatchObject({ supplierRegistered: false, allowedActions: [], purchase: { number: "C-000004", stateName: "Borrador" } });
  });

  it("la propuesta sale del XML guardado; una descartada: 409", async () => {
    for (const table of ["tbl_products", "tbl_supplier_product_aliases", "tbl_product_barcodes", "tbl_inventory_lots"]) prismaMock[table].findMany.mockResolvedValue([]);
    prismaMock.tbl_received_invoices.findFirst.mockResolvedValue({ rin_state: "PENDING", rin_xml: invoiceXml() });
    await expect(service.getReceivedInvoiceProposal({ rinId: 3 })).resolves.toMatchObject({ rinId: 3, supId: 8, invoiceNumber: "FE-1", summary: { rows: 1 } });
    prismaMock.tbl_received_invoices.findFirst.mockResolvedValue({ rin_state: "DISCARDED", rin_xml: "" });
    await expect(service.getReceivedInvoiceProposal({ rinId: 3 })).rejects.toMatchObject({ statusCode: 409 });
  });
});

it("invoiceParts: los .xml y .zip por nombre o tipo, también dentro de un correo reenviado", () => {
  const structure = {
    type: "multipart/mixed",
    childNodes: [
      { part: "1", type: "text/plain" },
      { part: "2", type: "application/octet-stream", dispositionParameters: { filename: "fe.ZIP" } },
      { part: "3", type: "application/pdf", parameters: { name: "fe.pdf" } },
      { part: "4", type: "message/rfc822", childNodes: [{ part: "4.1", type: "text/html" }, { part: "4.2", type: "text/xml" }] },
    ],
  };
  expect(invoiceParts(structure)).toEqual([
    { part: "2", name: "fe.ZIP" },
    { part: "4.2", name: "" },
  ]);
  expect(invoiceParts({ type: "application/zip", parameters: { name: "fe.zip" } })).toEqual([{ part: "1", name: "fe.zip" }]);
});
