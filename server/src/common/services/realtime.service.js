// Tiempo real (ARCHITECTURE, "Tiempo real"; DESGLOSE_NOTIFICACIONES_ETAPA_D, P9). Guarda la instancia de
// Socket.IO que crea server/socket.js; los services emiten por aquí, nunca importan socket.js.
// Sin instancia (tests, npm run job) no hace nada: lo emitido ya quedó en la BD y el cliente lo lee al
// reconectar. Se emite siempre DESPUÉS del commit, nunca dentro de la transacción.
import { logger } from "../configs/logger.config.js";

let io = null;

export const userRoom = (useId) => `user:${useId}`;
export const sessionRoom = (sid) => `session:${sid}`;

/** La registra socket.js al arrancar; null al cerrar. */
export const setRealtimeServer = (server) => {
  io = server;
};

/** Evento dirigido a todas las pestañas abiertas de un usuario. Nunca lanza. */
export const emitToUser = (useId, event, payload) => {
  if (!io || !Number.isInteger(useId)) return;
  try {
    io.to(userRoom(useId)).emit(event, payload);
  } catch (err) {
    logger.error(`[socket] No se pudo emitir ${event} al usuario ${useId}: ${err.message}`);
  }
};

/** Desconecta los sockets de una sesión (cierre de sesión). */
export const disconnectSession = (sid) => {
  if (!io || !sid) return;
  io.in(sessionRoom(sid)).disconnectSockets(true);
};

/** Desconecta los sockets de un usuario, salvo los de `exceptSid` (cambio de contraseña, restablecerla). */
export const disconnectUser = (useId, { exceptSid } = {}) => {
  if (!io || !Number.isInteger(useId)) return;
  const target = exceptSid ? io.in(userRoom(useId)).except(sessionRoom(exceptSid)) : io.in(userRoom(useId));
  target.disconnectSockets(true);
};
