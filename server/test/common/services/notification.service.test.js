import { jest } from "@jest/globals";
import { createPrismaMock } from "../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const emitToUser = jest.fn();
const sendPushNotifications = jest.fn(() => Promise.resolve());
jest.unstable_mockModule("../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../src/common/services/realtime.service.js", () => ({ emitToUser }));
jest.unstable_mockModule("../../../src/common/services/push.service.js", () => ({ sendPushNotifications }));
const { NOTIFICATION_EVENT, NOTIFICATION_TYPES, createNotifications, deleteOldReadNotifications, findUsersWithPermission, publishNotifications } =
  await import("../../../src/common/services/notification.service.js");

const STOCK_VIEW = 400;

describe("notification.service (SPEC_NOTIFICACIONES, etapa D)", () => {
  beforeEach(() => {
    prismaMock.tbl_notifications.create.mockImplementation(({ data }) => Promise.resolve({ ntf_id: 1, ntf_read_at: null, ntf_create_at: new Date(), ...data }));
  });

  it("createNotifications rechaza el cliente global: se crea en la transacción del caso de uso", async () => {
    await expect(createNotifications(prismaMock, [{ useId: 1, type: NOTIFICATION_TYPES.LOW_STOCK, title: "x", body: "y" }])).rejects.toThrow(/tx/);
  });

  it("createNotifications rechaza un tipo que no está en el catálogo", async () => {
    await expect(createNotifications({ ...prismaMock }, [{ useId: 1, type: "OTRO", title: "x", body: "y" }])).rejects.toThrow(/Tipo/);
  });

  it("crea una por destinatario, de sistema, y recorta título y texto a su largo", async () => {
    const rows = await createNotifications({ ...prismaMock }, [
      { useId: 3, type: NOTIFICATION_TYPES.EMAIL_FAILED, title: "t".repeat(200), body: "b".repeat(1200), link: "/billing/documents" },
      { useId: 4, type: NOTIFICATION_TYPES.EMAIL_FAILED, title: "Hola", body: "Texto" },
    ]);
    expect(rows).toHaveLength(2);
    const first = prismaMock.tbl_notifications.create.mock.calls.at(-2)[0].data;
    expect(first).toMatchObject({ use_id: 3, ntf_create_by: null, ntf_link: "/billing/documents" });
    expect(first.ntf_title).toHaveLength(150);
    expect(first.ntf_body).toHaveLength(1000);
    expect(prismaMock.tbl_notifications.create.mock.calls.at(-1)[0].data.ntf_link).toBeNull();
  });

  it("publishNotifications emite cada una solo a su destinatario", () => {
    emitToUser.mockClear();
    publishNotifications([
      { ntf_id: 1, use_id: 3, ntf_type: "LOW_STOCK", ntf_title: "A", ntf_body: "a", ntf_link: null, ntf_read_at: null, ntf_create_at: null },
      { ntf_id: 2, use_id: 4, ntf_type: "LOW_STOCK", ntf_title: "B", ntf_body: "b", ntf_link: "/inventory/stock", ntf_read_at: null, ntf_create_at: null },
    ]);
    expect(emitToUser).toHaveBeenCalledTimes(2);
    expect(emitToUser).toHaveBeenCalledWith(3, NOTIFICATION_EVENT, expect.objectContaining({ ntfId: 1, title: "A" }));
    expect(emitToUser).toHaveBeenCalledWith(4, NOTIFICATION_EVENT, expect.objectContaining({ ntfId: 2, link: "/inventory/stock" }));
    // Etapa F: las mismas filas salen como push, una sola vez.
    expect(sendPushNotifications).toHaveBeenCalledTimes(1);
    expect(sendPushNotifications.mock.calls[0][0].map((r) => r.ntf_id)).toEqual([1, 2]);
  });

  it("findUsersWithPermission: el perfil concede, la excepción niega o concede", async () => {
    prismaMock.tbl_users.findMany.mockResolvedValue([
      { use_id: 1, pro_id: 1 }, // perfil con el permiso
      { use_id: 2, pro_id: 1 }, // perfil con el permiso, excepción que lo niega
      { use_id: 3, pro_id: 2 }, // perfil sin el permiso
      { use_id: 4, pro_id: 2 }, // perfil sin el permiso, excepción que lo concede
    ]);
    prismaMock.tbl_profile_permissions.findMany.mockResolvedValue([{ pro_id: 1 }]);
    prismaMock.tbl_user_permissions.findMany.mockResolvedValue([
      { use_id: 2, per_id: STOCK_VIEW, usp_granted: 0 },
      { use_id: 4, per_id: STOCK_VIEW, usp_granted: 1 },
    ]);
    expect(await findUsersWithPermission(STOCK_VIEW)).toEqual([1, 4]);
    expect(prismaMock.tbl_users.findMany.mock.calls.at(-1)[0].where).toEqual({ sta_id: 1 });
  });

  it("deleteOldReadNotifications borra solo las leídas hace más de 90 días", async () => {
    prismaMock.tbl_notifications.deleteMany.mockResolvedValue({ count: 5 });
    const now = new Date("2026-12-02T12:30:00Z");
    expect(await deleteOldReadNotifications({ now })).toEqual({ deleted: 5 });
    expect(prismaMock.tbl_notifications.deleteMany.mock.calls.at(-1)[0].where).toEqual({ ntf_read_at: { lt: new Date("2026-09-03T12:30:00Z") } });
  });
});
