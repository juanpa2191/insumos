// Socket.IO sobre el mismo servidor HTTP (ARCHITECTURE, "Tiempo real"; DESGLOSE_NOTIFICACIONES_ETAPA_D, P8–P10).
// - El handshake se autentica con la cookie del access token: mismo JWT y misma sesión viva que verifyToken
//   (SECURITY.md, "Socket.IO y CORS"). Nada que mande el cliente decide quién es.
// - Cada socket entra a user:<useId> y session:<sid>; los services emiten con realtime.service.
// - Cada 60 s se desconectan los sockets cuya sesión ya no está viva (vencida, revocada por un administrador).
// - Una sola instancia (PM2 sin cluster): con varias haría falta un adaptador (Redis).
import { Server } from "socket.io";
import { prisma } from "./src/common/configs/prismaClient.js";
import { corsOptions } from "./src/common/configs/cors.config.js";
import { logger } from "./src/common/configs/logger.config.js";
import { ACTIVE_STATUS } from "./src/common/constants/status.constants.js";
import { ACCESS_COOKIE, findLiveSession, verifyAccessToken } from "./src/common/services/session.service.js";
import { sessionRoom, setRealtimeServer, userRoom } from "./src/common/services/realtime.service.js";

/** Mensaje del error de handshake: el cliente renueva la sesión y reconecta (FRONTEND_STANDARD, SocketProvider). */
export const UNAUTHORIZED = "unauthorized";
export const SESSION_SWEEP_MS = 60_000;

/** Lee una cookie del encabezado Cookie del handshake. */
export const readCookie = (header, name) => {
  for (const part of String(header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
};

/** Middleware del handshake: sin cookie, con JWT inválido o vencido, o sin sesión viva → unauthorized. */
export const authenticateHandshake = async (socket, next) => {
  const token = readCookie(socket.handshake.headers?.cookie, ACCESS_COOKIE);
  if (!token) return next(new Error(UNAUTHORIZED));
  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch {
    return next(new Error(UNAUTHORIZED));
  }
  try {
    const session = await findLiveSession(claims);
    if (!session) return next(new Error(UNAUTHORIZED));
    socket.data.useId = session.tbl_users.use_id;
    socket.data.sid = session.ses_key;
    return next();
  } catch (err) {
    logger.error(`[socket] Handshake: ${err.message}`);
    return next(new Error(UNAUTHORIZED));
  }
};

export const joinRooms = (socket) => {
  socket.join(userRoom(socket.data.useId));
  socket.join(sessionRoom(socket.data.sid));
};

/** Desconecta los sockets cuya sesión ya no existe, venció o es de un usuario inactivo. Devuelve cuántos. */
export const sweepDeadSessions = async (io, now = new Date()) => {
  const sockets = await io.fetchSockets();
  const sids = [...new Set(sockets.map((socket) => socket.data.sid).filter(Boolean))];
  if (!sids.length) return 0;
  const live = await prisma.tbl_sessions.findMany({
    where: { ses_key: { in: sids }, ses_expires_at: { gt: now }, tbl_users: { sta_id: ACTIVE_STATUS } },
    select: { ses_key: true },
  });
  const alive = new Set(live.map((row) => row.ses_key));
  let closed = 0;
  for (const socket of sockets) {
    if (!alive.has(socket.data.sid)) {
      socket.disconnect(true);
      closed += 1;
    }
  }
  return closed;
};

/** Crea el servidor de sockets, lo registra en realtime.service y arranca el barrido. Devuelve { io, close }. */
export const createSocketServer = (httpServer) => {
  const io = new Server(httpServer, {
    cors: { origin: corsOptions.origin, credentials: true },
    serveClient: false,
  });
  io.use(authenticateHandshake);
  io.on("connection", joinRooms);
  setRealtimeServer(io);

  const timer = setInterval(() => {
    sweepDeadSessions(io).catch((err) => logger.error(`[socket] Barrido de sesiones: ${err.message}`));
  }, SESSION_SWEEP_MS);
  timer.unref();

  const close = () => {
    clearInterval(timer);
    setRealtimeServer(null);
    return new Promise((resolve) => io.close(() => resolve()));
  };
  return { io, close };
};
