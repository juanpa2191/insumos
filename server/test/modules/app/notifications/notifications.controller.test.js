import { jest } from "@jest/globals";

const paginationNotifications = jest.fn().mockResolvedValue({ results: [] });
const readNotification = jest.fn().mockResolvedValue({ message: "ok" });
jest.unstable_mockModule("../../../../src/modules/app/notifications/notifications.service.js", () => ({
  paginationNotifications,
  readNotification,
  getUnreadCount: jest.fn(),
  readAllNotifications: jest.fn(),
}));
const { paginationNotificationsController, readNotificationController } = await import("../../../../src/modules/app/notifications/notifications.controller.js");

const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

describe("notifications.controller (autoservicio, ENDPOINT_STANDARD paso 1)", () => {
  it("el listado es siempre del usuario de la sesión: ignora un useId del body", async () => {
    await paginationNotificationsController({ user: { useId: 4 }, body: { useId: 99, first: 0, rows: 20 } }, res(), jest.fn());
    expect(paginationNotifications.mock.calls[0][0]).toEqual({ useId: 4, unread: undefined, first: 0, rows: 20 });
  });

  it("marcar leída actúa con el usuario de la sesión, no con el del body", async () => {
    await readNotificationController({ user: { useId: 4 }, ip: "::1", body: { ntfId: 7, useId: 99 } }, res(), jest.fn());
    expect(readNotification.mock.calls[0][0]).toMatchObject({ ntfId: 7, ctx: { useId: 4 } });
  });
});
