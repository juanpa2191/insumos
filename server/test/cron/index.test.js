import { jest } from "@jest/globals";
import cron from "node-cron";

jest.unstable_mockModule("../../src/common/services/emailOutbox.service.js", () => ({
  processDueEmails: jest.fn().mockResolvedValue({ sent: 0, failed: 0, skipped: 0 }),
}));
jest.unstable_mockModule("../../src/modules/main.emails.js", () => ({}));
jest.unstable_mockModule("../../src/common/services/notification.service.js", () => ({ deleteOldReadNotifications: jest.fn().mockResolvedValue({ deleted: 2 }) }));
jest.unstable_mockModule("../../src/modules/auth/auth.service.js", () => ({ deleteExpiredResetCodes: jest.fn().mockResolvedValue({ deleted: 0 }) }));
jest.unstable_mockModule("../../src/modules/inventory/stock/stockAlerts.js", () => ({
  runLotExpiryAlerts: jest.fn().mockResolvedValue({ expiring: 1, expired: 0, notifications: 2 }),
}));
jest.unstable_mockModule("../../src/modules/purchasing/receivedInvoices/invoiceMail.service.js", () => ({
  runInvoiceMailJob: jest.fn().mockResolvedValue({ skipped: "sin configurar" }),
}));
const { CRON_JOBS, runJob } = await import("../../src/cron/index.js");

describe("procesos programados", () => {
  it("cada job tiene un nombre único y una expresión válida", () => {
    const names = CRON_JOBS.map((job) => job.name);
    expect(new Set(names).size).toBe(names.length);
    for (const job of CRON_JOBS) expect(cron.validate(job.schedule)).toBe(true);
  });

  it("runJob corre el job pedido y rechaza uno que no existe", async () => {
    await expect(runJob("emailOutbox")).resolves.toEqual({ sent: 0, failed: 0, skipped: 0 });
    await expect(runJob("noExiste")).rejects.toThrow(/No existe el job/);
  });

  it("notificationCleanup borra las notificaciones leídas viejas", async () => {
    await expect(runJob("notificationCleanup")).resolves.toEqual({ deleted: 2 });
  });

  it("invoiceMail revisa el buzón de facturas", async () => {
    await expect(runJob("invoiceMail")).resolves.toEqual({ skipped: "sin configurar" });
  });

  it("lotExpiry corre el aviso de vencimientos", async () => {
    await expect(runJob("lotExpiry")).resolves.toEqual({ expiring: 1, expired: 0, notifications: 2 });
  });
});
