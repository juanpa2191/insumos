import { jest } from "@jest/globals";
import { createPrismaMock } from "./helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const findLiveSession = jest.fn();
const verifyAccessToken = jest.fn();
jest.unstable_mockModule("../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../src/common/services/session.service.js", () => ({ ACCESS_COOKIE: "token", findLiveSession, verifyAccessToken }));
const { UNAUTHORIZED, authenticateHandshake, joinRooms, readCookie, sweepDeadSessions } = await import("../socket.js");

const handshake = (cookie) => ({ handshake: { headers: cookie === undefined ? {} : { cookie } }, data: {} });
const run = async (socket) => {
  const next = jest.fn();
  await authenticateHandshake(socket, next);
  return next.mock.calls[0][0];
};

describe("socket.js: handshake autenticado (SECURITY.md, Socket.IO)", () => {
  beforeEach(() => {
    verifyAccessToken.mockReset();
    findLiveSession.mockReset();
  });

  it("readCookie toma la cookie pedida entre varias", () => {
    expect(readCookie("a=1; token=abc.def; b=2", "token")).toBe("abc.def");
    expect(readCookie("tokenx=1", "token")).toBeNull();
    expect(readCookie(undefined, "token")).toBeNull();
  });

  it("sin cookie: rechazado", async () => {
    expect((await run(handshake())).message).toBe(UNAUTHORIZED);
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it("con un JWT inválido o vencido: rechazado", async () => {
    verifyAccessToken.mockImplementation(() => {
      throw new Error("jwt expired");
    });
    expect((await run(handshake("token=malo"))).message).toBe(UNAUTHORIZED);
  });

  it("con la sesión cerrada o el usuario inactivo: rechazado", async () => {
    verifyAccessToken.mockReturnValue({ useId: 5, sid: "s1" });
    findLiveSession.mockResolvedValue(null);
    expect((await run(handshake("token=ok"))).message).toBe(UNAUTHORIZED);
  });

  it("con sesión viva: el usuario sale de la sesión, no de lo que mande el cliente", async () => {
    verifyAccessToken.mockReturnValue({ useId: 5, sid: "s1" });
    findLiveSession.mockResolvedValue({ ses_key: "s1", tbl_users: { use_id: 5 } });
    const socket = handshake("token=ok");
    socket.handshake.auth = { useId: 99 };
    expect(await run(socket)).toBeUndefined();
    expect(socket.data).toEqual({ useId: 5, sid: "s1" });
    const join = jest.fn();
    joinRooms({ ...socket, join });
    expect(join.mock.calls.map((c) => c[0])).toEqual(["user:5", "session:s1"]);
  });

  it("el barrido desconecta solo los sockets cuya sesión ya no está viva", async () => {
    const alive = { data: { sid: "s1" }, disconnect: jest.fn() };
    const dead = { data: { sid: "s2" }, disconnect: jest.fn() };
    prismaMock.tbl_sessions.findMany.mockResolvedValue([{ ses_key: "s1" }]);
    const io = { fetchSockets: jest.fn().mockResolvedValue([alive, dead]) };
    expect(await sweepDeadSessions(io, new Date("2026-12-02T15:00:00Z"))).toBe(1);
    expect(dead.disconnect).toHaveBeenCalledWith(true);
    expect(alive.disconnect).not.toHaveBeenCalled();
    expect(prismaMock.tbl_sessions.findMany.mock.calls.at(-1)[0].where).toMatchObject({ ses_key: { in: ["s1", "s2"] }, tbl_users: { sta_id: 1 } });
  });
});
