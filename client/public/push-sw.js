// Notificaciones push en el service worker (DESGLOSE_NOTIFICACIONES_ETAPA_F, F9–F11).
//
// Solo escucha 'push' y 'notificationclick': no intercepta peticiones ni guarda nada en caché (DEC-042,
// engineering/decisiones/DEC-042-pwa-solo-cascara.md). En producción lo carga el sw.js de vite-plugin-pwa con importScripts; mientras ese no exista
// (desarrollo, o antes de la PWA), PushService lo registra directamente en la base de la app.

// IIFE: con importScripts comparte el ámbito global del sw.js de Workbox; nada queda suelto en él.
(() => {
  const ICON = 'images/pwa-192x192.png';
  // Insignia de la barra de estado: Android usa solo el canal alfa, así que es la silueta blanca del logo
  // sobre fondo transparente (con el ícono a color sale un cuadrado sólido).
  const BADGE = 'images/push-badge-96x96.png';
  const OPEN_MESSAGE = 'notification:open';

  /** Ruta interna de la app (siempre empieza con una sola "/") resuelta contra la base donde vive la app. */
  const appUrl = (link) => {
    const path = typeof link === 'string' && link.startsWith('/') && !link.startsWith('//') ? link.slice(1) : '';
    return new URL(path, self.registration.scope).href;
  };

  self.addEventListener('push', (event) => {
    let data = {};
    try {
      data = event.data ? event.data.json() : {};
    } catch {
      data = { title: event.data ? event.data.text() : '' };
    }

    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
        // Con una ventana de la app con el foco, ya sale el aviso breve del socket: no se duplica (F10).
        if (windows.some((client) => client.focused)) return undefined;
        return self.registration.showNotification(data.title || 'Nuevo aviso', {
          body: data.body || '',
          icon: new URL(ICON, self.registration.scope).href,
          badge: new URL(BADGE, self.registration.scope).href,
          tag: data.ntfId ? `ntf-${data.ntfId}` : undefined,
          lang: 'es',
          data: { ntfId: data.ntfId ?? null, link: data.link ?? null }
        });
      })
    );
  });

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const { ntfId = null, link = null } = event.notification.data || {};

    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
        const scope = self.registration.scope;
        const existing = windows.find((client) => client.url.startsWith(scope));
        if (existing) {
          // La app abierta marca la notificación leída y navega, como un clic en la campana (F11).
          await existing.focus();
          existing.postMessage({ type: OPEN_MESSAGE, ntfId, link });
          return;
        }
        await self.clients.openWindow(appUrl(link));
      })
    );
  });
})();
