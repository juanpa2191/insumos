import { createPrismaMock } from "../../../helpers/prisma.mock.js";
import { jest } from "@jest/globals";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/app/notifications/notifications.service.js");

const ctx = { useId: 5, ip: "127.0.0.1", operationId: "op" };
const row = (overrides = {}) => ({
  ntf_id: 9,
  use_id: 5,
  ntf_type: "EMAIL_FAILED",
  ntf_title: "No se pudo enviar un correo",
  ntf_body: "x",
  ntf_link: "/billing/documents",
  ntf_read_at: null,
  ntf_create_at: new Date("2026-12-02T15:00:00Z"),
  ...overrides,
});

describe("app/notifications (SPEC_NOTIFICACIONES, etapa D)", () => {
  it("lista solo las del usuario de la sesión, más recientes primero, como DTO", async () => {
    prismaMock.tbl_notifications.findMany.mockResolvedValue([row()]);
    prismaMock.tbl_notifications.count.mockResolvedValue(1);
    const page = await service.paginationNotifications({ useId: 5, first: 0, rows: 20 });
    const args = prismaMock.tbl_notifications.findMany.mock.calls.at(-1)[0];
    expect(args.where).toEqual({ use_id: 5 });
    expect(args.orderBy).toEqual({ ntf_id: "desc" });
    expect(page.results[0]).toMatchObject({ ntfId: 9, type: "EMAIL_FAILED", link: "/billing/documents", readAt: null });
    expect(page.results[0].use_id).toBeUndefined();
  });

  it("con unread filtra las no leídas", async () => {
    prismaMock.tbl_notifications.findMany.mockResolvedValue([]);
    prismaMock.tbl_notifications.count.mockResolvedValue(0);
    await service.paginationNotifications({ useId: 5, unread: true });
    expect(prismaMock.tbl_notifications.findMany.mock.calls.at(-1)[0].where).toEqual({ use_id: 5, ntf_read_at: null });
  });

  it("el conteo de la insignia cuenta solo las no leídas del usuario", async () => {
    prismaMock.tbl_notifications.count.mockResolvedValue(3);
    expect(await service.getUnreadCount({ useId: 5 })).toEqual({ count: 3 });
    expect(prismaMock.tbl_notifications.count.mock.calls.at(-1)[0].where).toEqual({ use_id: 5, ntf_read_at: null });
  });

  it("marcar leída filtra por el usuario de la sesión y deja su autoría", async () => {
    prismaMock.tbl_notifications.updateMany.mockResolvedValue({ count: 1 });
    expect(await service.readNotification({ ntfId: 9, ctx })).toEqual({ message: "Notificación leída." });
    const { where, data } = prismaMock.tbl_notifications.updateMany.mock.calls.at(-1)[0];
    expect(where).toEqual({ ntf_id: 9, use_id: 5, ntf_read_at: null });
    expect(data).toMatchObject({ ntf_update_by: 5 });
    expect(data.ntf_read_at).toBeInstanceOf(Date);
  });

  it("una ya leída responde 200 sin cambiar nada", async () => {
    prismaMock.tbl_notifications.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.tbl_notifications.count.mockResolvedValue(1);
    await expect(service.readNotification({ ntfId: 9, ctx })).resolves.toEqual({ message: "Notificación leída." });
  });

  it("una ajena o inexistente responde 404, sin distinguirlas", async () => {
    prismaMock.tbl_notifications.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.tbl_notifications.count.mockResolvedValue(0);
    await expect(service.readNotification({ ntfId: 10, ctx })).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.tbl_notifications.count.mock.calls.at(-1)[0].where).toEqual({ ntf_id: 10, use_id: 5 });
  });

  it("marcar todas toca solo las no leídas del usuario", async () => {
    prismaMock.tbl_notifications.updateMany.mockResolvedValue({ count: 4 });
    expect(await service.readAllNotifications({ ctx })).toMatchObject({ updated: 4 });
    expect(prismaMock.tbl_notifications.updateMany.mock.calls.at(-1)[0].where).toEqual({ use_id: 5, ntf_read_at: null });
  });
});
