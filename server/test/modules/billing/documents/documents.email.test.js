// Envío de la cuenta de cobro por correo (DESGLOSE_CORREO_ETAPA_B, B3; DEC-041).
import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const ENV_MOCK = { isProduction: false, mail: { configured: false } };
const enqueueEmail = jest.fn();
const dispatchEmail = jest.fn();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../../src/common/configs/env.config.js", () => ({ ENV: ENV_MOCK }));
jest.unstable_mockModule("../../../../src/common/services/emailOutbox.service.js", () => ({
  EMAIL_KINDS: { CHARGE_ACCOUNT: "CHARGE_ACCOUNT" },
  enqueueEmail,
  dispatchEmail,
}));
const service = await import("../../../../src/modules/billing/documents/documents.service.js");
const { emailRecipients, chargeAccountSubject } = await import("../../../../src/modules/billing/documents/documentsTerms.js");

const ctx = { useId: 3, ip: "::1", operationId: "op" };
const KEY = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
const document = (overrides = {}) => ({
  bdo_id: 9,
  bdo_type: "CHARGE_ACCOUNT",
  bdo_number: 6325,
  bdo_state: "ISSUED",
  sta_id: 1,
  cus_id: 8,
  bdo_customer_snapshot: { email: "viejo@example.com" },
  bdo_issuer_snapshot: { COMPANY_TRADE_NAME: "INSUMO MÉDICO-HOSPITALARIO" },
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  ENV_MOCK.isProduction = false;
  ENV_MOCK.mail.configured = false;
  prismaMock.tbl_email_outbox.findUnique.mockResolvedValue(null);
  prismaMock.tbl_billing_documents.findUnique.mockResolvedValue(document());
  prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_value: "empresa@example.com" });
  enqueueEmail.mockResolvedValue({ emo_id: 51, emo_state: "PENDING" });
});

describe("emailRecipients y asunto (reglas puras)", () => {
  it("quita repetidos sin distinguir mayúsculas y no copia a la empresa si ya está en Para", () => {
    expect(emailRecipients({ to: ["a@x.co", "A@X.co", "b@x.co"], copyCompany: true, companyEmail: "e@x.co" })).toEqual({ to: "a@x.co, b@x.co", cc: "e@x.co", count: 2 });
    expect(emailRecipients({ to: ["E@x.co"], copyCompany: true, companyEmail: "e@x.co" }).cc).toBeNull();
    expect(emailRecipients({ to: ["a@x.co"], copyCompany: false, companyEmail: "e@x.co" }).cc).toBeNull();
    expect(emailRecipients({ to: ["a@x.co"], copyCompany: true, companyEmail: "" }).cc).toBeNull();
  });

  it("asunto con el nombre comercial, o el del emisor, o solo el número", () => {
    expect(chargeAccountSubject("CC-1", { COMPANY_TRADE_NAME: "T", COMPANY_ISSUER_NAME: "E" })).toBe("Cuenta de cobro CC-1 — T");
    expect(chargeAccountSubject("CC-1", { COMPANY_ISSUER_NAME: "E" })).toBe("Cuenta de cobro CC-1 — E");
    expect(chargeAccountSubject("CC-1", null)).toBe("Cuenta de cobro CC-1");
  });
});

describe("sendDocumentEmail", () => {
  it("bloquea la cuenta, encola con copia a la empresa, escribe la bitácora y despacha después", async () => {
    const result = await service.sendDocumentEmail({ bdoId: 9, to: ["cliente@example.com"], copyCompany: true, ctx, idempotencyKey: KEY });

    expect(prismaMock.$queryRawUnsafe.mock.calls[0][0]).toMatch(/tbl_billing_documents .*FOR UPDATE/);
    expect(enqueueEmail.mock.calls[0][1]).toMatchObject({
      kind: "CHARGE_ACCOUNT",
      refId: 9,
      to: "cliente@example.com",
      cc: "empresa@example.com",
      subject: "Cuenta de cobro CC-6325 — INSUMO MÉDICO-HOSPITALARIO",
      createdBy: 3,
      idempotencyKey: KEY,
    });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_entity: "DOCUMENTO_COBRO", aud_operation: "ENVIAR_CORREO", aud_new_value: "cliente@example.com" });
    expect(dispatchEmail).toHaveBeenCalledWith(51);
    expect(result).toEqual({ message: "La cuenta de cobro CC-6325 se está enviando a cliente@example.com.", emoId: 51, bdoId: 9, state: "PENDING" });
  });

  it("una cuenta anulada no se envía: 409, sin encolar", async () => {
    prismaMock.tbl_billing_documents.findUnique.mockResolvedValue(document({ bdo_state: "CANCELLED" }));
    await expect(service.sendDocumentEmail({ bdoId: 9, to: ["c@x.co"], copyCompany: false, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 409 });
    expect(enqueueEmail).not.toHaveBeenCalled();
    expect(dispatchEmail).not.toHaveBeenCalled();
  });

  it("producción sin SMTP: 503 antes de tocar la BD", async () => {
    ENV_MOCK.isProduction = true;
    await expect(service.sendDocumentEmail({ bdoId: 9, to: ["c@x.co"], copyCompany: false, ctx, idempotencyKey: KEY })).rejects.toMatchObject({ statusCode: 503 });
    expect(prismaMock.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it("reintento con la misma clave: devuelve el envío original sin encolar otro", async () => {
    const { payloadHash } = await import("../../../../src/common/services/idempotency.service.js");
    prismaMock.tbl_email_outbox.findUnique.mockResolvedValue({
      emo_id: 51,
      emo_ref_id: 9,
      emo_to: "c@x.co",
      emo_state: "SENT",
      emo_create_by: 3,
      emo_idempotency_hash: payloadHash({ bdoId: 9, to: "c@x.co", cc: null }),
    });
    const result = await service.sendDocumentEmail({ bdoId: 9, to: ["c@x.co"], copyCompany: false, ctx, idempotencyKey: KEY });
    expect(enqueueEmail).not.toHaveBeenCalled();
    expect(result).toMatchObject({ emoId: 51, state: "SENT" });
  });
});

describe("getEmailInfo", () => {
  it("propone el correo actual del cliente y trae el historial con el autor", async () => {
    prismaMock.tbl_billing_documents.findFirst.mockResolvedValue(document());
    prismaMock.tbl_customers.findUnique.mockResolvedValue({ cus_email: "nuevo@example.com" });
    prismaMock.tbl_email_outbox.findMany.mockResolvedValue([
      { emo_id: 51, emo_to: "nuevo@example.com", emo_cc: null, emo_state: "FAILED", emo_attempts: 2, emo_preview: false, emo_last_error: "SMTP caído", emo_sent_at: null, emo_create_at: new Date(), emo_create_by: 3 },
    ]);
    prismaMock.tbl_users.findMany.mockResolvedValue([{ use_id: 3, use_name: "Ana", use_lastname: "Ruiz" }]);

    const info = await service.getEmailInfo(9);
    expect(info).toMatchObject({ numberText: "CC-6325", canSend: true, defaultTo: ["nuevo@example.com"], companyEmail: "empresa@example.com", mailPreview: true });
    expect(info.history[0]).toMatchObject({ stateName: "Falló", createdByName: "Ana Ruiz", lastError: "SMTP caído" });
  });

  it("sin correo actual usa el de la copia; una anulada no se puede enviar", async () => {
    prismaMock.tbl_billing_documents.findFirst.mockResolvedValue(document({ bdo_state: "CANCELLED" }));
    prismaMock.tbl_customers.findUnique.mockResolvedValue({ cus_email: null });
    prismaMock.tbl_email_outbox.findMany.mockResolvedValue([]);
    const info = await service.getEmailInfo(9);
    expect(info).toMatchObject({ defaultTo: ["viejo@example.com"], canSend: false });
  });
});
