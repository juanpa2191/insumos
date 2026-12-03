// Notificaciones push en el navegador (DESGLOSE_NOTIFICACIONES_ETAPA_F, F12–F13).
//
// Un solo service worker por app: en producción el sw.js de la PWA, que carga public/push-sw.js. Si todavía no
// hay ninguno registrado (desarrollo), se registra push-sw.js en la misma base: cuando la PWA registre su sw.js
// en ese alcance, reemplaza el script y la suscripción se conserva.
//
// El permiso del navegador es por sitio, no por usuario: la marca OWNER_KEY dice qué usuario activó el push en
// este navegador, para no entregarle a otro usuario los avisos del anterior.
import { deletePushSubscriptionAPI, getPushConfigAPI, savePushSubscriptionAPI } from 'api/requests/notificationsApi';

const BASE = import.meta.env.BASE_URL || '/';
const PUSH_SW_URL = `${BASE}push-sw.js`;
const OWNER_KEY = 'insumos.push.owner';

/** Mensaje que manda el service worker al tocar un aviso con la app abierta. */
export const PUSH_OPEN_MESSAGE = 'notification:open';

export const PUSH_STATES = Object.freeze({
  UNSUPPORTED: 'unsupported', // el navegador no tiene Web Push
  NEEDS_INSTALL: 'needs-install', // iPhone/iPad sin la app en la pantalla de inicio
  SERVER_OFF: 'server-off', // el servidor no tiene claves VAPID
  DENIED: 'denied', // el usuario lo bloqueó en el navegador
  OFF: 'off',
  ON: 'on'
});

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export const isPushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const readOwner = () => {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
};
const writeOwner = (useId) => {
  try {
    if (useId == null) localStorage.removeItem(OWNER_KEY);
    else localStorage.setItem(OWNER_KEY, String(useId));
  } catch {
    // Sin almacenamiento (modo privado estricto): el push funciona igual, solo sin la marca.
  }
};

/** Clave pública VAPID (base64url) a los bytes que pide pushManager.subscribe. */
const keyToBytes = (base64url) => {
  const base64 = `${base64url}${'='.repeat((4 - (base64url.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

const sameKey = (buffer, bytes) => {
  if (!buffer) return false;
  const current = new Uint8Array(buffer);
  return current.length === bytes.length && current.every((value, index) => value === bytes[index]);
};

/** El registro del service worker de la app, sin crearlo. */
const findRegistration = () => navigator.serviceWorker.getRegistration(BASE);

/** El registro existente o, si no hay ninguno, push-sw.js; espera a que esté activo. */
const ensureRegistration = async () => {
  if (!(await findRegistration())) await navigator.serviceWorker.register(PUSH_SW_URL);
  return navigator.serviceWorker.ready;
};

const saveSubscription = (subscription) => {
  const { endpoint, keys } = subscription.toJSON();
  return savePushSubscriptionAPI({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } });
};

/** Suscripción del navegador con la clave actual del servidor (si cambió la clave, se rehace). */
const subscribe = async (registration, publicKey) => {
  const bytes = keyToBytes(publicKey);
  const current = await registration.pushManager.getSubscription();
  if (current && sameKey(current.options?.applicationServerKey, bytes)) return current;
  if (current) await current.unsubscribe();
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
};

/** Estado del interruptor de este dispositivo. */
export const getPushState = async (useId) => {
  if (!isPushSupported()) return isIos() && !isStandalone() ? PUSH_STATES.NEEDS_INSTALL : PUSH_STATES.UNSUPPORTED;
  const { data } = await getPushConfigAPI();
  if (!data.enabled) return PUSH_STATES.SERVER_OFF;
  if (Notification.permission === 'denied') return PUSH_STATES.DENIED;
  if (Notification.permission !== 'granted') return PUSH_STATES.OFF;
  const registration = await findRegistration();
  const subscription = registration && (await registration.pushManager.getSubscription());
  return subscription && readOwner() === String(useId) ? PUSH_STATES.ON : PUSH_STATES.OFF;
};

/**
 * Activa el push en este dispositivo. Llamar desde el gesto del usuario (clic): Safari solo pide el permiso así,
 * por eso el permiso se pide antes de cualquier espera.
 */
export const enablePush = async (useId) => {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? PUSH_STATES.DENIED : PUSH_STATES.OFF;
  const { data } = await getPushConfigAPI();
  if (!data.enabled) return PUSH_STATES.SERVER_OFF;
  const registration = await ensureRegistration();
  const subscription = await subscribe(registration, data.publicKey);
  await saveSubscription(subscription);
  writeOwner(useId);
  return PUSH_STATES.ON;
};

/** Desactiva el push en este dispositivo: en el servidor y en el navegador. */
export const disablePush = async () => {
  const registration = await findRegistration();
  const subscription = registration && (await registration.pushManager.getSubscription());
  if (subscription) {
    await deletePushSubscriptionAPI(subscription.endpoint);
    await subscription.unsubscribe();
  }
  writeOwner(null);
  return PUSH_STATES.OFF;
};

/**
 * Al cargar la sesión (F13): si el navegador ya está suscrito y lo activó este usuario, se vuelve a guardar
 * (queda en la sesión nueva); si lo activó otro, se anula. Nunca pide permiso. Silencioso: no lanza.
 */
export const resumePush = async (useId) => {
  try {
    if (!isPushSupported() || Notification.permission !== 'granted') return;
    const registration = await findRegistration();
    const current = registration && (await registration.pushManager.getSubscription());
    if (!current) return;
    if (readOwner() !== String(useId)) {
      await current.unsubscribe();
      writeOwner(null);
      return;
    }
    const { data } = await getPushConfigAPI();
    if (!data.enabled) return;
    await saveSubscription(await subscribe(registration, data.publicKey));
  } catch {
    // El push no es crítico: el interruptor muestra el estado real cuando el usuario abre la campana.
  }
};

/** Al cerrar sesión: anula la suscripción del navegador (la fila del servidor se borra con la sesión). */
export const forgetPush = async () => {
  try {
    if (!isPushSupported()) return;
    const registration = await findRegistration();
    const subscription = registration && (await registration.pushManager.getSubscription());
    if (subscription) await subscription.unsubscribe();
  } catch {
    // Si falla, la suscripción queda huérfana en el navegador: el servidor ya no la tiene y resumePush la anula.
  } finally {
    writeOwner(null);
  }
};
