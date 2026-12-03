import { jest } from "@jest/globals";
import { createPrismaMock } from "../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const sendMail = jest.fn();
jest.unstable_mockModule("../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../src/common/services/mail.service.js", () => ({
  sendMail,
  describeMailError: (err) => String(err?.message ?? err),
}));
const outbox = await import("../../../src/common/services/emailOutbox.service.js");
const { EMAIL_KINDS, EMAIL_STATES, MAX_EMAIL_ATTEMPTS, enqueueEmail, processEmail, processDueEmails, registerEmailKind, clearEmailKinds, setEmailFailedHandler } = outbox;

const NOW = new Date("2026-12-02T15:00:00Z");
const row = (overrides = {}) => ({
  emo_id: 7,
  emo_kind: EMAIL_KINDS.CHARGE_ACCOUNT,
  emo_ref_id: 42,
  emo_to: "cliente@example.com",
  emo_cc: null,
  emo_subject: "Cuenta de cobro CC-6325",
  emo_attempts: 0,
  emo_last_error: null,
  ...overrides,
});
const build = jest.fn();

const lastFinish = () => prismaMock.tbl_email_outbox.update.mock.calls.at(-1)[0];

describe("emailOutbox.service (DEC-041)", () => {
  beforeEach(() => {
    clearEmailKinds();
    registerEmailKind(EMAIL_KINDS.CHARGE_ACCOUNT, build);
    build.mockResolvedValue({ html: "<p>x</p>", text: "x", attachments: [] });
    prismaMock.tbl_email_outbox.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.tbl_email_outbox.findUnique.mockResolvedValue(row());
    prismaMock.tbl_email_outbox.update.mockImplementation(({ data }) => Promise.resolve(row(data)));
    setEmailFailedHandler(jest.fn());
  });

  it("enqueueEmail rechaza el cliente global: el correo se encola en la transacción del caso de uso", async () => {
    await expect(enqueueEmail(prismaMock, { kind: EMAIL_KINDS.CHARGE_ACCOUNT, refId: 1, to: "a@b.co", subject: "x" })).rejects.toThrow(/tx/);
  });

  it("enqueueEmail deja el correo PENDING, vencido ya, con su autor", async () => {
    const tx = { ...prismaMock };
    await enqueueEmail(tx, { kind: EMAIL_KINDS.CHARGE_ACCOUNT, refId: 42, to: "a@b.co", subject: "x", createdBy: 3, now: NOW });
    expect(prismaMock.tbl_email_outbox.create.mock.calls.at(-1)[0].data).toMatchObject({
      emo_state: EMAIL_STATES.PENDING,
      emo_next_attempt_at: NOW,
      emo_create_by: 3,
      emo_ref_id: 42,
    });
  });

  it("enqueueEmail trunca la hora al segundo: la columna datetime redondea y el envío inmediato no lo vería vencido", async () => {
    const tx = { ...prismaMock };
    await enqueueEmail(tx, { kind: EMAIL_KINDS.CHARGE_ACCOUNT, refId: 42, to: "a@b.co", subject: "x", now: new Date("2026-12-02T15:00:59.700Z") });
    expect(prismaMock.tbl_email_outbox.create.mock.calls.at(-1)[0].data.emo_next_attempt_at).toEqual(new Date("2026-12-02T15:00:59.000Z"));
  });

  it("si otro proceso ya lo reservó, no envía nada", async () => {
    prismaMock.tbl_email_outbox.updateMany.mockResolvedValue({ count: 0 });
    expect(await processEmail(7, { now: NOW })).toBeNull();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("la reserva pasa a SENDING solo desde un estado vencido", async () => {
    await processEmail(7, { now: NOW });
    const { where, data } = prismaMock.tbl_email_outbox.updateMany.mock.calls.at(-1)[0];
    expect(data).toMatchObject({ emo_state: EMAIL_STATES.SENDING, emo_claimed_at: NOW });
    expect(where.emo_id).toBe(7);
    expect(where.OR[0]).toMatchObject({ emo_attempts: { lt: MAX_EMAIL_ATTEMPTS }, emo_next_attempt_at: { lte: NOW } });
  });

  it("envía lo que arma el constructor y deja la fila SENT", async () => {
    sendMail.mockResolvedValue({ messageId: "<m1>", preview: true });
    expect(await processEmail(7, { now: NOW })).toBe(EMAIL_STATES.SENT);
    expect(build).toHaveBeenCalledWith(42);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "cliente@example.com", subject: "Cuenta de cobro CC-6325", html: "<p>x</p>" }));
    expect(lastFinish().data).toMatchObject({ emo_state: EMAIL_STATES.SENT, emo_attempts: 1, emo_preview: true, emo_message_id: "<m1>", emo_claimed_at: null });
  });

  it("un fallo deja FAILED con el intento contado y la siguiente espera", async () => {
    sendMail.mockRejectedValue(new Error("SMTP caído"));
    expect(await processEmail(7, { now: NOW })).toBe(EMAIL_STATES.FAILED);
    expect(lastFinish().data).toMatchObject({
      emo_state: EMAIL_STATES.FAILED,
      emo_attempts: 1,
      emo_last_error: "SMTP caído",
      emo_next_attempt_at: new Date(NOW.getTime() + 60_000),
    });
  });

  it("al quinto fallo no programa otro intento y avisa", async () => {
    const handler = jest.fn();
    setEmailFailedHandler(handler);
    prismaMock.tbl_email_outbox.findUnique.mockResolvedValue(row({ emo_attempts: MAX_EMAIL_ATTEMPTS - 1 }));
    sendMail.mockRejectedValue(new Error("SMTP caído"));
    await processEmail(7, { now: NOW });
    expect(lastFinish().data).toMatchObject({ emo_attempts: MAX_EMAIL_ATTEMPTS, emo_next_attempt_at: null });
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ emo_id: 7, emo_attempts: MAX_EMAIL_ATTEMPTS }));
  });

  it("un tipo sin constructor se registra como fallo, sin enviar", async () => {
    clearEmailKinds();
    expect(await processEmail(7, { now: NOW })).toBe(EMAIL_STATES.FAILED);
    expect(sendMail).not.toHaveBeenCalled();
    expect(lastFinish().data.emo_last_error).toMatch(/constructor/);
  });

  it("processDueEmails procesa los vencidos y cuenta el resultado", async () => {
    prismaMock.tbl_email_outbox.findMany.mockResolvedValue([{ emo_id: 7 }, { emo_id: 8 }]);
    prismaMock.tbl_email_outbox.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    sendMail.mockResolvedValue({ messageId: null, preview: false });
    expect(await processDueEmails({ now: NOW })).toEqual({ sent: 1, failed: 0, skipped: 1 });
  });
});
