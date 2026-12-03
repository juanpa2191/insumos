// Tiempo real (FRONTEND_STANDARD, "Sesión y tiempo real"; DESGLOSE_NOTIFICACIONES_ETAPA_D, P13).
// Una conexión de Socket.IO por pestaña mientras hay sesión. El handshake viaja con la cookie httpOnly del
// access token: si el servidor lo rechaza por token vencido ("unauthorized"), se renueva la sesión con
// refreshSession() y se reconecta una vez; si la renovación falla, la sesión terminó.
import PropTypes from 'prop-types';
import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { refreshSession, SESSION_EXPIRED_EVENT } from 'api/services/httpCliente';
import useAuth from 'hooks/useAuth';

export const SocketContext = createContext(null);

// En desarrollo y con la SPA servida por el servidor, el socket va al mismo origen. Con una API en otro
// origen (VITE_API_URL absoluta), al origen de la API.
const apiUrl = import.meta.env.VITE_API_URL;
const SOCKET_URL = apiUrl?.startsWith('http') ? new URL(apiUrl).origin : undefined;

export function SocketProvider({ children }) {
  const { isLoggedIn } = useAuth();
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    if (!isLoggedIn) return undefined;
    const client = io(SOCKET_URL, { withCredentials: true });
    let retried = false;

    client.on('connect', () => {
      retried = false;
    });
    // Un rechazo del handshake no se reintenta solo: se renueva la sesión y se reconecta una vez.
    client.on('connect_error', async (err) => {
      if (err?.message !== 'unauthorized' || retried) return;
      retried = true;
      try {
        await refreshSession();
        client.connect();
      } catch {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
    });

    setSocket(client);
    return () => {
      client.disconnect();
      setSocket(null);
    };
  }, [isLoggedIn]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

SocketProvider.propTypes = { children: PropTypes.node };

/** El socket de la pestaña, o null mientras no hay sesión. */
export const useSocket = () => useContext(SocketContext);
