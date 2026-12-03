# Desglose en tareas: notificaciones, etapa F (notificaciones push)

**Pedido:** "que las notificaciones también tengan push notification" (2026-12-02). **Decidido por el usuario** el mismo día: Web Push real (llega con la app cerrada, en el computador y en el teléfono), con la dependencia `web-push`, una tabla nueva y la app instalable (manifest + service worker); el aviso muestra **título y texto completos** (también en la pantalla bloqueada); producción **tiene HTTPS**.
**Clasificación:** cambio de BD (tabla nueva, registro transitorio) + dependencia nueva + tres endpoints de autoservicio + service worker y manifest en el cliente. Sin permiso nuevo: cada usuario activa el push para sí mismo.
**Depende de:** etapa D ([desglose](DESGLOSE_NOTIFICACIONES_ETAPA_D.md)): `tbl_notifications`, `publishNotifications`. Ningún aviso existente cambia: el push sale del mismo punto que el socket.
**Estado:** implementado en el servidor y el cliente (2026-12-02): tests unitarios, lint, build y prueba en vivo de la API (config, guardado idempotente, SSRF/http/claves inválidas 400, quitar, borrado en cascada al cerrar sesión, envío real a FCM con un endpoint inventado: firma VAPID aceptada, 404 borra la fila). **Falta** la prueba en un navegador real (recibir el aviso, clic, iPhone instalado) y que la PWA ([`DESGLOSE_PWA`](DESGLOSE_PWA.md), T2 y T4) cargue `push-sw.js` en su `sw.js`.
**Coordinación con la PWA** (acordada con esa propuesta, su decisión P12): un solo service worker. El `sw.js` de `vite-plugin-pwa` carga `push-sw.js` con `importScripts` y lo deja fuera del precache; `push-sw.js` se sirve con `no-cache`. Manifest, íconos, `index.html`, `vite.config.js` y `server/app.js` son de la PWA, no de esta etapa.
**Cómo probarlo:** `npm run dev` (localhost:3000) usa solo `push-sw.js`; `npm run build && npm run preview` (localhost:3001) usa el `sw.js` de la PWA con `push-sw.js` adentro ([DEC-042](../../engineering/decisiones/DEC-042-pwa-solo-cascara.md)). Son orígenes distintos: cada uno pide permiso y tiene su propia suscripción. La prueba final se hace en 3001.

## Cómo funciona

```text
caso de uso ──commit──► publishNotifications(filas)
                          ├─ Socket.IO user:<id>        (pestañas abiertas: campana + aviso breve)
                          └─ sendPushNotifications(filas) (después, sin esperar)
                               └─ por cada suscripción viva del destinatario → servicio de push del navegador
                                    └─ service worker (sw.js) → aviso del sistema → clic: abre o enfoca la app en ntf_link
```

## Decisiones del planificador

| # | Decisión | Por qué |
| --- | --- | --- |
| F1 | Tabla `tbl_push_subscriptions` (prefijo `psu`): `use_id`, **`ses_id` con FK `ON DELETE CASCADE` a `tbl_sessions`**, `psu_endpoint` varchar(500) `UNIQUE`, `psu_p256dh` varchar(100), `psu_auth` varchar(50), `psu_user_agent` varchar(255) nulo; cuatro columnas de creación y actualización, sin estado ni borrado lógico | Registro transitorio de [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md) ("Tablas exentas"), como `tbl_sessions`. La suscripción vive lo que vive la sesión: cerrar sesión, cambiar o restablecer la contraseña, el reuso del refresh o la limpieza de sesiones vencidas la borran en la BD sin código extra. En un equipo compartido, el siguiente usuario no recibe avisos del anterior |
| F2 | Se envía solo a suscripciones con la sesión viva (`ses_expires_at > now`) y el usuario activo | Una sesión vencida que aún no se borró no recibe avisos |
| F3 | `save_push_subscription` hace **upsert por `psu_endpoint`** (el navegador da siempre el mismo endpoint): reasigna usuario y sesión a la actual. **Sin `Idempotency-Key`**: la clave natural `UNIQUE` hace que repetirlo deje el mismo resultado (como crear la sesión en el login). Tope: 10 suscripciones por usuario; al pasarlo se borran las más viejas | DEC-016 pide clave para lo que crea registros que no tienen clave natural; aquí la hay |
| F4 | **Lista blanca de servicios de push** para el endpoint: `https://` y host `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`, `*.push.services.mozilla.com`. Otro host → 400 | El servidor hace un POST a esa URL: sin lista blanca, un usuario con sesión registraría una URL interna (SSRF) |
| F5 | Envío **después del commit, sin esperar** (`publishNotifications` no cambia de firma ni lanza). `TTL` 24 h, `urgency: normal`, tiempo de espera 10 s. Respuesta 404/410 → se borra la suscripción; otro error → log, sin reintento | Un servicio de push caído no frena ni deshace nada; la campana ya tiene el aviso |
| F6 | Contenido del push: `{ ntfId, type, title, body, link }` (el mismo DTO de la campana, sin fechas). El servicio de push lo recibe **cifrado** (RFC 8291) | Decisión del usuario: título y texto completos |
| F7 | Claves VAPID en `server/.env`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. **Desarrollo:** si faltan, `loadEnv.js` genera el par y lo escribe en `.env` (DEC-037). **Producción:** se crean a mano (`npx web-push generate-vapid-keys`); sin claves el push queda **apagado** (como el correo sin SMTP), con una clave sola o sin `VAPID_SUBJECT` el servidor no arranca | Cambiar las claves invalida todas las suscripciones: nunca se regeneran solas en producción |
| F8 | Endpoints en `app/notifications` (autoservicio, solo `verifyToken`): `GET /get_push_config` → `{ enabled, publicKey }`; `POST /save_push_subscription`; `PUT /delete_push_subscription` (por endpoint y siempre del propio usuario; si no existe, igual 200). Sin bitácora, como marcar leídas | Mismo criterio que la etapa D |
| F9 | Cliente: `public/push-sw.js`, solo con `push` y `notificationclick`, sin `fetch` ni caché, envuelto en una IIFE (comparte el ámbito del `sw.js` de Workbox). Si no hay ningún service worker registrado (desarrollo, o antes de la PWA), `PushService` registra `push-sw.js` en `BASE_URL` con el alcance por defecto; si ya hay uno, usa ese. El manifest y los íconos los pone la PWA; el aviso usa `/images/pwa-192x192.png` | Un solo service worker por alcance. iPhone solo recibe push con la app instalada en la pantalla de inicio (iOS 16.4+), lo que depende del manifest de la PWA |
| F10 | En `push`, si una ventana de la app **tiene el foco**, no se muestra el aviso del sistema (ya sale el aviso breve del socket); en cualquier otro caso se muestra con `tag: ntf-<id>` | Evita el aviso doble con la app en primer plano |
| F11 | Clic en el aviso: enfoca una ventana abierta y le envía `{ type: 'notification:open', ntfId, link }` (la campana la marca leída y navega); sin ventana, abre la app en el enlace | Mismo comportamiento que el clic en la campana |
| F12 | Interruptor "Avisos en este dispositivo" en el panel de la campana (teléfono y escritorio). Estados: no soportado (en iPhone sin instalar: "Agrega la app a la pantalla de inicio para recibir avisos"), bloqueado por el navegador, apagado, encendido. Activar pide permiso (gesto del usuario, obligatorio en iOS) | Opt-in explícito por dispositivo |
| F13 | Al cargar la sesión, si el navegador ya tiene una suscripción: si la activó **el mismo usuario** (marca en `localStorage`) se vuelve a guardar (queda en la sesión nueva); si fue otro, se anula. Al cerrar sesión, el cliente anula la suscripción del navegador (la fila ya la borra la cascada) | El permiso del navegador es por sitio, no por usuario |

## Fichas

### F1. Migración `0039_create_push_subscriptions.sql` (BD)

- Tabla de F1, `UNIQUE uq_push_subscriptions_endpoint (psu_endpoint)`, índice `idx_push_subscriptions_user (use_id)`, CHECK `ck_push_subscriptions_endpoint` (`psu_endpoint LIKE 'https://%'`), FK de `use_id`, `ses_id` (cascada), `psu_create_by`, `psu_update_by`.
- Aplicar (`npm run db:setup`), `npx prisma db pull`, renombrar relaciones de autoría (`PushSubscriptionCreatedBy`/`UpdatedBy`), `npx prisma generate`. INV-D39 en `database/migrations/README.md`. `uq_push_subscriptions_endpoint` interno en `notifications.uniques.js` + `main.uniques.js`.

### F2. Configuración y claves VAPID (servidor)

- `npm install web-push` en `server/`.
- `loadEnv.js`: `ensureVapidKeys()` en desarrollo (F7), con `crypto` de Node (P-256: pública sin comprimir de 65 bytes y privada `d`, en base64url).
- `env.config.js`: `ENV.push = { publicKey, privateKey, subject, configured }` con las reglas de F7. `.env.template`: las tres variables comentadas. `setupEnv.js` de tests: sin claves.

### F3. `push.service.js` (servidor)

- `common/services/push.service.js`: `isAllowedPushEndpoint(url)` (F4), `getPushConfig()`, `sendPushNotifications(rows)` (F2, F5, F6).
- `notification.service.js`: `publishNotifications` llama a `sendPushNotifications(rows)` al final (sin `await`; nunca lanza).
- **Tests:** apagado no consulta nada; envía a cada suscripción viva del destinatario con el contenido de F6; 410 borra la suscripción; otro error no lanza; lista blanca (FCM, Apple, Mozilla, WNS sí; `http://`, IP, host interno, `fcm.googleapis.com.evil.com` no).

### F4. Endpoints (servidor)

- `notifications.validation.js`: `savePushSubscriptionSchema` (`endpoint` con F4, `keys.p256dh` base64url 80–100, `keys.auth` base64url 16–40), `deletePushSubscriptionSchema`.
- `notifications.service.js`: `getPushConfig`, `savePushSubscription({ endpoint, keys, userAgent, ctx })` (sesión por `ctx.sid`; push apagado → 503 "Las notificaciones push no están configuradas en el servidor."), `deletePushSubscription`.
- Controller y rutas de F8.
- **Tests:** guardar asocia al usuario y la sesión de la petición, no del body; tope de 10; borrar solo filtra por el usuario de la sesión; push apagado → 503.

### F5. Manejadores push del service worker (cliente)

- `client/public/push-sw.js` (F9–F11). Nada más: manifest, íconos e `index.html` son de la PWA.
- En la PWA (no en esta etapa): `workbox: { importScripts: ['push-sw.js'], globIgnores: ['push-sw.js'] }` y `push-sw.js` en `PWA_NO_CACHE_FILES`.

### F6. Interruptor y sesión (cliente)

- `api/requests/notificationsApi.js`: `getPushConfigAPI`, `savePushSubscriptionAPI`, `deletePushSubscriptionAPI`.
- `services/PushService.js`: soporte, estado, `enablePush(useId)`, `disablePush()`, `resumePush(useId)` (F13), `forgetPush()` (logout).
- `layout/MainLayout/Header/PushToggle.jsx`: el interruptor de F12, dentro de `NotificationsMenu` (popover y diálogo).
- `NotificationsMenu.jsx`: `resumePush` al montar; escucha el mensaje `notification:open` del service worker. `AuthContext.logout`: `forgetPush()` antes de `logoutAPI()`.
- Probar a 360/390 px.

### F7. Documentación

- SPEC_NOTIFICACIONES (etapa F), PROJECT_STATE, ARCHITECTURE (push, HTTPS, claves), STACK (dependencia y variables), este desglose.
