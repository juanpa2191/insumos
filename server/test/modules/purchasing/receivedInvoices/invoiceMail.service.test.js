import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";
import { attachedDocumentXml, COMPANY_NIT, cufe, invoiceXml } from "../../../helpers/invoice.fixtures.js";

const prismaMock = createPrismaMock();
const invoiceMail = { configured: true };
let mailbox;

jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../../src/common/configs/env.config.js", () => ({ ENV: { invoiceMail, push: { configured: false } } }));
jest.unstable_mockModule("../../../../src/modules/purchasing/receivedInvoices/invoiceMailbox.js", () => ({ withInvoiceMailbox: jest.fn((work) => mailbox(work)) }));

const { checkInvoiceMail, checkMailNow, classifyFiles, getMailStatus, MAX_MAILS_PER_RUN, runInvoiceMailJob } = await import(
  "../../../../src/modules/purchasing/receivedInvoices/invoiceMail.service.js"
);

const RULES = { companyNit: COMPANY_NIT, cutoff: "2027-01-01" };
const file = (text, name = "fe.xml") => ({ name, buffer: Buffer.from(text, "utf8") });
const mail = (...files) => ({ from: "Proveedor <f@p.co>", subject: "Factura", receivedAt: new Date("2027-01-16T12:00:00Z"), files });

/** Buzón simulado: { uid: correo | Error }. */
const mailboxWith = (mails, { usable = true, since } = {}) => (mailbox = (work) =>
  work({
    uidValidity: 7n,
    usable: () => usable,
    search: async (date) => {
      since?.(date);
      return Object.keys(mails).map(Number);
    },
    read: async (uid) => {
      if (mails[uid] instanceof Error) throw mails[uid];
      return mails[uid];
    },
  }));

const settings = { INVOICE_MAIL_CUTOFF_DATE: "2027-01-01", COMPANY_NIT };
const storedMail = (call = 0) => prismaMock.tbl_invoice_mails.upsert.mock.calls[call][0].create;
const notified = () => prismaMock.tbl_notifications.create.mock.calls.map(([{ data }]) => data);

beforeEach(() => {
  jest.clearAllMocks();
  invoiceMail.configured = true;
  settings.INVOICE_MAIL_CUTOFF_DATE = "2027-01-01";
  prismaMock.tbl_settings.findUnique.mockImplementation(({ where }) => Promise.resolve({ set_value: settings[where.set_key] }));
  prismaMock.tbl_invoice_mails.findMany.mockResolvedValue([]);
  prismaMock.tbl_invoice_mails.upsert.mockResolvedValue({ ima_id: 1 });
  prismaMock.tbl_received_invoices.findMany.mockResolvedValue([]);
  prismaMock.tbl_received_invoices.create.mockResolvedValue({ rin_id: 10 });
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_notifications.findFirst.mockResolvedValue(null);
  prismaMock.tbl_notifications.create.mockImplementation(({ data }) => Promise.resolve({ ntf_id: 1, ...data }));
  prismaMock.tbl_users.findMany.mockResolvedValue([{ use_id: 5, pro_id: 1 }]);
  prismaMock.tbl_profile_permissions.findMany.mockResolvedValue([{ pro_id: 1 }]);
  prismaMock.tbl_user_permissions.findMany.mockResolvedValue([]);
});

describe("classifyFiles: qué factura entra", () => {
  it("la factura de la empresa, suelta o en AttachedDocument, entra una sola vez", () => {
    const { candidates, outcomes } = classifyFiles([file(invoiceXml()), file(attachedDocumentXml(invoiceXml()))], RULES);
    expect(outcomes).toEqual([]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ cufe: cufe(1), invoiceNumber: "FE-1", printedDate: "2027-01-15", payableTotal: "30000.00", buyerNit: "85469217" });
    expect(candidates[0].invoiceXml).toContain("<cbc:UUID");
  });

  it.each([
    ["otro comprador", file(invoiceXml({ buyer: "900111222" })), "OTHER_BUYER"],
    ["anterior al corte", file(invoiceXml({ issueDate: "2026-12-31" })), "BEFORE_CUTOFF"],
    ["sin CUFE", file(invoiceXml({ uuid: "" })), "UNREADABLE"],
    ["XML con DTD", file('<!DOCTYPE x [<!ENTITY a "b">]><Invoice/>'), "UNREADABLE"],
    ["adjunto que pasa del tope", { name: "fe.zip", buffer: null }, "UNREADABLE"],
    ["nota crédito", file("<CreditNote><ID>1</ID></CreditNote>"), "NOT_INVOICE"],
  ])("%s → %s", (_name, attachment, result) => {
    const classified = classifyFiles([attachment], RULES);
    expect(classified.candidates).toEqual([]);
    expect(classified.outcomes.map((o) => o.result)).toEqual([result]);
  });

  it("emitida el mismo día del corte entra; la emisión saltada más reciente queda anotada", () => {
    expect(classifyFiles([file(invoiceXml({ issueDate: "2027-01-01" }))], RULES).candidates).toHaveLength(1);
    const old = [file(invoiceXml({ seed: 2, issueDate: "2026-11-02" })), file(invoiceXml({ seed: 3, issueDate: "2026-12-30" }))];
    expect(classifyFiles(old, RULES).skippedIssueDate).toBe("2026-12-30");
  });
});

describe("checkInvoiceMail", () => {
  it("guarda el correo y sus dos facturas por verificar, y avisa una vez por usuario", async () => {
    const since = jest.fn();
    mailboxWith({ 11: mail(file(invoiceXml()), file(invoiceXml({ seed: 2 }))) }, { since });
    await expect(checkInvoiceMail()).resolves.toEqual({ mails: 1, failed: 0, remaining: 0, received: 2 });
    expect(since).toHaveBeenCalledWith(new Date("2026-12-31T00:00:00.000Z"));
    expect(storedMail()).toMatchObject({ ima_uid_validity: 7n, ima_uid: 11n, ima_result: "RECEIVED", ima_skipped_issue_date: null });
    expect(prismaMock.tbl_received_invoices.create.mock.calls[0][0].data).toMatchObject({ ima_id: 1, rin_cufe: cufe(1), rin_supplier_nit: "900304556", rin_line_count: 1, rin_state: "PENDING" });
    const audited = JSON.stringify(prismaMock.tbl_audit_log.createMany.mock.calls);
    expect(audited).not.toContain("<Invoice");
    expect(notified()).toEqual([expect.objectContaining({ use_id: 5, ntf_type: "INVOICE_RECEIVED", ntf_title: "Llegaron 2 facturas por verificar", ntf_link: "/purchasing/purchases?tab=received" })]);
    // Recibir no toca el inventario ni las compras.
    expect(prismaMock.tbl_inventory_movements.create).not.toHaveBeenCalled();
    expect(prismaMock.tbl_purchases.create).not.toHaveBeenCalled();
  });

  it("una factura ya recibida queda como repetida, sin crearla ni avisar", async () => {
    prismaMock.tbl_received_invoices.findMany.mockResolvedValue([{ rin_cufe: cufe(1) }]);
    mailboxWith({ 11: mail(file(invoiceXml())) });
    await expect(checkMailNow()).resolves.toMatchObject({ received: 0, message: "Correo revisado: no hay facturas nuevas." });
    expect(storedMail().ima_result).toBe("DUPLICATED");
    expect(prismaMock.tbl_received_invoices.create).not.toHaveBeenCalled();
    expect(notified()).toEqual([]);
  });

  it("un correo sin adjuntos de factura queda anotado", async () => {
    mailboxWith({ 11: mail() });
    await checkInvoiceMail();
    expect(storedMail()).toMatchObject({ ima_result: "NOT_INVOICE", ima_detail: null });
  });

  it("no repite los leídos; pide de nuevo los que el corte dejó fuera y ahora entran", async () => {
    settings.INVOICE_MAIL_CUTOFF_DATE = "2026-12-01";
    prismaMock.tbl_invoice_mails.findMany.mockResolvedValue([{ ima_uid: 11n }]);
    mailboxWith({ 11: mail(), 12: mail(file(invoiceXml({ issueDate: "2026-12-30" }))) });
    await expect(checkInvoiceMail()).resolves.toMatchObject({ mails: 1, received: 1 });
    expect(prismaMock.tbl_invoice_mails.findMany.mock.calls[0][0].where).toEqual({
      ima_uid_validity: 7n,
      OR: [{ ima_skipped_issue_date: null }, { ima_skipped_issue_date: { lt: new Date("2026-12-01T00:00:00.000Z") } }],
    });
    expect(storedMail().ima_uid).toBe(12n);
  });

  it("un correo que falla no detiene a los demás ni queda como leído", async () => {
    mailboxWith({ 11: new Error("parte dañada"), 12: mail(file(invoiceXml())) });
    await expect(checkInvoiceMail()).resolves.toMatchObject({ mails: 1, failed: 1, received: 1 });
    expect(prismaMock.tbl_invoice_mails.upsert).toHaveBeenCalledTimes(1);
  });

  it("si la conexión se corta, lo que alcanzó a entrar se avisa y la revisión falla", async () => {
    mailboxWith({ 11: mail(file(invoiceXml())), 12: new Error("corte") }, { usable: false });
    await expect(checkInvoiceMail()).rejects.toMatchObject({ statusCode: 503 });
    expect(notified()).toHaveLength(1);
  });

  it("lee hasta el tope por corrida y dice cuántos faltan", async () => {
    mailboxWith(Object.fromEntries(Array.from({ length: MAX_MAILS_PER_RUN + 3 }, (_, i) => [i + 1, mail()])));
    await expect(checkInvoiceMail()).resolves.toMatchObject({ mails: MAX_MAILS_PER_RUN, remaining: 3 });
  });

  it("dos revisiones a la vez: la segunda recibe 409 y el job se salta", async () => {
    let finish;
    mailbox = () => new Promise((resolve) => (finish = resolve));
    const running = checkInvoiceMail();
    await expect(checkInvoiceMail()).rejects.toMatchObject({ statusCode: 409 });
    await expect(runInvoiceMailJob()).resolves.toEqual({ skipped: "ya en curso" });
    await new Promise((resolve) => setImmediate(resolve));
    finish();
    await running;
    expect(getMailStatus().running).toBe(false);
  });

  it("sin credencial: 503 a pedido y el job no hace nada", async () => {
    invoiceMail.configured = false;
    await expect(checkInvoiceMail()).rejects.toMatchObject({ statusCode: 503, message: "El correo de facturas no está configurado." });
    await expect(runInvoiceMailJob()).resolves.toEqual({ skipped: "sin configurar" });
  });

  it("al tercer fallo seguido avisa, y no repite si ya avisó en el último día", async () => {
    mailboxWith({});
    await checkInvoiceMail(); // pone los fallos en cero
    mailbox = () => Promise.reject(Object.assign(new Error("Invalid credentials"), { authenticationFailed: true }));
    await expect(checkInvoiceMail()).rejects.toMatchObject({ statusCode: 503, message: "El correo rechazó el usuario o la clave de aplicación." });
    await expect(checkInvoiceMail()).rejects.toThrow();
    expect(notified()).toEqual([]);
    await expect(checkInvoiceMail()).rejects.toThrow();
    expect(notified()).toEqual([expect.objectContaining({ ntf_type: "INVOICE_MAIL_FAILED" })]);
    prismaMock.tbl_notifications.findFirst.mockResolvedValue({ ntf_id: 1 });
    await expect(checkInvoiceMail()).rejects.toThrow();
    expect(notified()).toHaveLength(1);
    expect(getMailStatus()).toMatchObject({ configured: true, lastError: "El correo rechazó el usuario o la clave de aplicación." });
  });
});
