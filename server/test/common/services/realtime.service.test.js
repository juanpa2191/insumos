import { jest } from "@jest/globals";
import { disconnectSession, disconnectUser, emitToUser, setRealtimeServer } from "../../../src/common/services/realtime.service.js";

/** Socket.IO falso: registra a qué salas se dirigió cada llamada. */
const fakeIo = () => {
  const calls = [];
  const chain = (rooms) => ({
    except: (room) => chain({ ...rooms, except: room }),
    emit: (event, payload) => calls.push({ ...rooms, event, payload }),
    disconnectSockets: (close) => calls.push({ ...rooms, disconnect: close }),
  });
  return { calls, to: (room) => chain({ room }), in: (room) => chain({ room }) };
};

describe("realtime.service (DESGLOSE_NOTIFICACIONES_ETAPA_D, P9)", () => {
  afterEach(() => setRealtimeServer(null));

  it("sin servidor (tests, npm run job) no hace nada ni lanza", () => {
    expect(() => emitToUser(1, "x", {})).not.toThrow();
    expect(() => disconnectSession("abc")).not.toThrow();
    expect(() => disconnectUser(1)).not.toThrow();
  });

  it("emite solo a la sala del usuario", () => {
    const io = fakeIo();
    setRealtimeServer(io);
    emitToUser(7, "notification:new", { ntfId: 1 });
    expect(io.calls).toEqual([{ room: "user:7", event: "notification:new", payload: { ntfId: 1 } }]);
  });

  it("no emite a un useId que no es entero", () => {
    const io = fakeIo();
    setRealtimeServer(io);
    emitToUser("7", "x", {});
    expect(io.calls).toEqual([]);
  });

  it("desconecta una sesión, o un usuario menos la sesión que se conserva", () => {
    const io = fakeIo();
    setRealtimeServer(io);
    disconnectSession("s1");
    disconnectUser(7, { exceptSid: "s2" });
    disconnectUser(8);
    expect(io.calls).toEqual([
      { room: "session:s1", disconnect: true },
      { room: "user:7", except: "session:s2", disconnect: true },
      { room: "user:8", disconnect: true },
    ]);
  });

  it("un error al emitir no sale del servicio", () => {
    setRealtimeServer({ to: () => ({ emit: jest.fn(() => { throw new Error("roto"); }) }) });
    expect(() => emitToUser(1, "x", {})).not.toThrow();
  });
});
