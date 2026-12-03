import { createPrismaMock } from "../../../helpers/prisma.mock.js";
import { jest } from "@jest/globals";

const prismaMock = createPrismaMock();
const pushConfig = { enabled: true, publicKey: "PUB" };
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../../src/common/services/push.service.js", () => ({ getPushConfig: () => ({ ...pushConfig }), sendPushNotifications: () => Promise.resolve() }));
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

describe("app/notifications: suscripciones push (DESGLOSE_NOTIFICACIONES_ETAPA_F)", () => {
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
  const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };

  beforeEach(() => {
    pushConfig.enabled = true;
    prismaMock.tbl_sessions.findFirst.mockReset().mockResolvedValue({ ses_id: 44 });
    prismaMock.tbl_push_subscriptions.upsert.mockReset().mockResolvedValue({ psu_id: 1 });
    prismaMock.tbl_push_subscriptions.findMany.mockReset().mockResolvedValue([]);
    prismaMock.tbl_push_subscriptions.deleteMany.mockReset().mockResolvedValue({ count: 0 });
  });

  it("guardar asocia el navegador al usuario y la sesión de la petición, con upsert por endpoint", async () => {
    await service.savePushSubscription({ endpoint, keys, userAgent: "UA", sid: "sid-1", ctx });
    expect(prismaMock.tbl_sessions.findFirst.mock.calls.at(-1)[0].where).toEqual({ ses_key: "sid-1", use_id: 5 });
    const args = prismaMock.tbl_push_subscriptions.upsert.mock.calls.at(-1)[0];
    expect(args.where).toEqual({ psu_endpoint: endpoint });
    expect(args.create).toMatchObject({ use_id: 5, ses_id: 44, psu_endpoint: endpoint, psu_p256dh: keys.p256dh, psu_auth: keys.auth, psu_create_by: 5 });
    expect(args.update).toMatchObject({ use_id: 5, ses_id: 44, psu_update_by: 5 });
    expect(args.update.psu_endpoint).toBeUndefined();
  });

  it("al pasar el tope borra las suscripciones más viejas del usuario", async () => {
    prismaMock.tbl_push_subscriptions.findMany.mockResolvedValue([{ psu_id: 2 }, { psu_id: 1 }]);
    await service.savePushSubscription({ endpoint, keys, sid: "sid-1", ctx });
    const query = prismaMock.tbl_push_subscriptions.findMany.mock.calls.at(-1)[0];
    expect(query).toMatchObject({ where: { use_id: 5 }, orderBy: { psu_id: "desc" }, skip: service.MAX_PUSH_SUBSCRIPTIONS });
    expect(prismaMock.tbl_push_subscriptions.deleteMany.mock.calls.at(-1)[0].where).toEqual({ psu_id: { in: [2, 1] } });
  });

  it("sin la sesión viva responde 401 y no guarda", async () => {
    prismaMock.tbl_sessions.findFirst.mockResolvedValue(null);
    await expect(service.savePushSubscription({ endpoint, keys, sid: "otra", ctx })).rejects.toMatchObject({ statusCode: 401 });
    expect(prismaMock.tbl_push_subscriptions.upsert).not.toHaveBeenCalled();
  });

  it("con el push apagado en el servidor responde 503", async () => {
    pushConfig.enabled = false;
    await expect(service.savePushSubscription({ endpoint, keys, sid: "sid-1", ctx })).rejects.toMatchObject({ statusCode: 503 });
  });

  it("quitar solo borra la del usuario de la sesión, y responde igual si no existía", async () => {
    await expect(service.deletePushSubscription({ endpoint, ctx })).resolves.toHaveProperty("message");
    expect(prismaMock.tbl_push_subscriptions.deleteMany.mock.calls.at(-1)[0].where).toEqual({ psu_endpoint: endpoint, use_id: 5 });
  });
});
