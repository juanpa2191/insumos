import { jest } from "@jest/globals";
import { createPrismaMock } from "../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const sendNotification = jest.fn();
const ENV = { push: { configured: true, publicKey: "PUB", privateKey: "PRIV", subject: "mailto:ops@empresa.com" } };
jest.unstable_mockModule("../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../src/common/configs/env.config.js", () => ({ ENV }));
jest.unstable_mockModule("web-push", () => ({ sendNotification }));
const { PUSH_TTL_SECONDS, getPushConfig, isAllowedPushEndpoint, sendPushNotifications } = await import("../../../src/common/services/push.service.js");

const ntf = (overrides = {}) => ({
  ntf_id: 7,
  use_id: 3,
  ntf_type: "LOW_STOCK",
  ntf_title: "Existencia baja: P-1",
  ntf_body: "Quedan 2",
  ntf_link: "/inventory/stock",
  ntf_read_at: null,
  ntf_create_at: new Date(),
  ...overrides,
});
const sub = (overrides = {}) => ({ psu_id: 1, use_id: 3, psu_endpoint: "https://fcm.googleapis.com/fcm/send/abc", psu_p256dh: "K", psu_auth: "A", ...overrides });

describe("push.service (DESGLOSE_NOTIFICACIONES_ETAPA_F)", () => {
  beforeEach(() => {
    ENV.push.configured = true;
    sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
    prismaMock.tbl_push_subscriptions.findMany.mockReset();
    prismaMock.tbl_push_subscriptions.deleteMany.mockReset().mockResolvedValue({ count: 1 });
  });

  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://web.push.apple.com/QGm",
    "https://wns2-par02p.notify.windows.com/w/?token=x",
  ])("acepta el servicio de push %s", (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(true);
  });

  it.each([
    // eslint-disable-next-line sonarjs/no-clear-text-protocols -- el caso de prueba es justamente un endpoint sin TLS
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.com/x",
    "https://evilpush.apple.com.attacker.net/x",
    "https://127.0.0.1/x",
    "https://localhost:4000/api/auth/logout",
    "https://fcm.googleapis.com:8443/x",
    "https://user:pass@fcm.googleapis.com/x",
    "https://internal.empresa.local/x",
    "no es una url",
    null,
  ])("rechaza %s (SSRF)", (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(false);
  });

  it("getPushConfig entrega la clave pública solo si está configurado", () => {
    expect(getPushConfig()).toEqual({ enabled: true, publicKey: "PUB" });
    ENV.push.configured = false;
    expect(getPushConfig()).toEqual({ enabled: false, publicKey: null });
  });

  it("apagado no consulta ni envía nada", async () => {
    ENV.push.configured = false;
    await sendPushNotifications([ntf()]);
    expect(prismaMock.tbl_push_subscriptions.findMany).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("envía cada aviso solo a las suscripciones vivas de su destinatario, cifrado con las claves del navegador", async () => {
    prismaMock.tbl_push_subscriptions.findMany.mockResolvedValue([sub(), sub({ psu_id: 2, psu_endpoint: "https://web.push.apple.com/x" }), sub({ psu_id: 3, use_id: 4, psu_endpoint: "https://fcm.googleapis.com/fcm/send/u4" })]);
    await sendPushNotifications([ntf(), ntf({ ntf_id: 8, use_id: 4, ntf_title: "Otro" })]);

    const where = prismaMock.tbl_push_subscriptions.findMany.mock.calls[0][0].where;
    expect(where.use_id).toEqual({ in: [3, 4] });
    expect(where.tbl_sessions.ses_expires_at.gt).toBeInstanceOf(Date);
    expect(where.tbl_users).toEqual({ sta_id: 1 });

    expect(sendNotification).toHaveBeenCalledTimes(3);
    const [subscription, payload, options] = sendNotification.mock.calls[0];
    expect(subscription).toEqual({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "K", auth: "A" } });
    expect(JSON.parse(payload)).toEqual({ ntfId: 7, type: "LOW_STOCK", title: "Existencia baja: P-1", body: "Quedan 2", link: "/inventory/stock" });
    expect(options).toMatchObject({ TTL: PUSH_TTL_SECONDS, vapidDetails: { subject: "mailto:ops@empresa.com", publicKey: "PUB", privateKey: "PRIV" } });
    const sent = sendNotification.mock.calls.map(([s, body]) => [s.endpoint, JSON.parse(body).ntfId]);
    expect(sent).toEqual([
      ["https://fcm.googleapis.com/fcm/send/abc", 7],
      ["https://web.push.apple.com/x", 7],
      ["https://fcm.googleapis.com/fcm/send/u4", 8],
    ]);
  });

  it("una suscripción que el servicio da por vencida (410/404) se borra; otro error no lanza ni borra", async () => {
    prismaMock.tbl_push_subscriptions.findMany.mockResolvedValue([sub({ psu_id: 1 }), sub({ psu_id: 2 }), sub({ psu_id: 3 })]);
    sendNotification
      .mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }))
      .mockRejectedValueOnce(Object.assign(new Error("not found"), { statusCode: 404 }))
      .mockRejectedValueOnce(Object.assign(new Error("boom"), { statusCode: 500 }));
    await expect(sendPushNotifications([ntf()])).resolves.toBeUndefined();
    expect(prismaMock.tbl_push_subscriptions.deleteMany.mock.calls.map(([args]) => args.where)).toEqual([{ psu_id: 1 }, { psu_id: 2 }]);
  });

  it("si la consulta falla, no lanza", async () => {
    prismaMock.tbl_push_subscriptions.findMany.mockRejectedValue(new Error("db caída"));
    await expect(sendPushNotifications([ntf()])).resolves.toBeUndefined();
  });
});
