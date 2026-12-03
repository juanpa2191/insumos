import { jest } from "@jest/globals";
import { createPrismaMock } from "../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const publishNotifications = jest.fn();
const createNotifications = jest.fn(async (_tx, items) => items.map((item, index) => ({ ntf_id: index + 1, ...item })));
const setEmailFailedHandler = jest.fn();
jest.unstable_mockModule("../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../src/common/services/notification.service.js", () => ({
  NOTIFICATION_TYPES: { EMAIL_FAILED: "EMAIL_FAILED" },
  createNotifications,
  publishNotifications,
}));
jest.unstable_mockModule("../../src/common/services/emailOutbox.service.js", () => ({
  EMAIL_KINDS: { CHARGE_ACCOUNT: "CHARGE_ACCOUNT" },
  MAX_EMAIL_ATTEMPTS: 5,
  registerEmailKind: jest.fn(),
  setEmailFailedHandler,
}));
jest.unstable_mockModule("../../src/modules/billing/documents/chargeAccountEmail.js", () => ({ buildChargeAccountEmail: jest.fn() }));
const { notifyEmailFailed } = await import("../../src/modules/main.emails.js");
// clearMocks limpia las llamadas antes de cada test: el registro, hecho al importar, se guarda aquí.
const registeredHandler = setEmailFailedHandler.mock.calls[0]?.[0];

const failed = (overrides = {}) => ({
  emo_id: 4,
  emo_kind: "CHARGE_ACCOUNT",
  emo_ref_id: 12,
  emo_to: "cliente@example.com",
  emo_subject: "Cuenta de cobro CC-6325",
  emo_attempts: 5,
  emo_last_error: "SMTP caído",
  emo_create_by: 3,
  ...overrides,
});

describe("main.emails: correo agotado → campana (SPEC_NOTIFICACIONES)", () => {
  it("queda registrado como manejador de la bandeja", () => {
    expect(registeredHandler).toBe(notifyEmailFailed);
  });

  it("avisa a quien pidió el envío, con enlace a Cuentas de cobro, y publica después de la transacción", async () => {
    const rows = await notifyEmailFailed(failed());
    expect(createNotifications.mock.calls.at(-1)[1]).toEqual([
      expect.objectContaining({
        useId: 3,
        type: "EMAIL_FAILED",
        title: "No se pudo enviar un correo",
        link: "/billing/documents",
        body: expect.stringContaining("«Cuenta de cobro CC-6325» a cliente@example.com no se envió tras 5 intentos: SMTP caído"),
      }),
    ]);
    expect(publishNotifications).toHaveBeenCalledWith(rows);
  });

  it("un correo sin autor solo queda en el log", async () => {
    createNotifications.mockClear();
    expect(await notifyEmailFailed(failed({ emo_create_by: null }))).toEqual([]);
    expect(createNotifications).not.toHaveBeenCalled();
  });
});
