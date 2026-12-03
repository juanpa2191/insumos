# Desglose en tareas: notificaciones, etapa D (campana y tiempo real)

**Propuesta aprobada:** [`SPEC_NOTIFICACIONES.md`](SPEC_NOTIFICACIONES.md) (2026-12-02), etapa D: "`tbl_notifications`, Socket.IO, campana". Dependencias (`socket.io`, `socket.io-client`) y tabla aprobadas con la spec.
**Clasificación:** CRUD simple de autoservicio (`app/notifications`) más infraestructura transversal (Socket.IO, `common/services`). Sin permiso nuevo.
**Estado:** implementado (fichas D1–D7, 2026-12-02). Tests unitarios, lint, build y prueba en vivo: API con dos usuarios, sockets con un servidor temporal que dispara el aviso de correo fallido dentro del proceso (en desarrollo el cron no corre), CHECK de la tabla, y la campana en el navegador a 360/390 y 1440 px. Hallazgo de la prueba: en el teléfono el aviso de react-toastify (arriba, a lo ancho) tapaba la campana; el de notificación nueva sale abajo (`showInfo`).

## Decisiones del planificador

| # | Decisión | Por qué |
| --- | --- | --- |
| P1 | `tbl_notifications` es un **registro transitorio** de DATABASE_STANDARD ("Tablas exentas"): cuatro columnas de autoría (`ntf_create_by` NULL porque la crea el sistema; `ntf_update_by` = el destinatario al marcarla leída), sin estado ni borrado lógico; se borra físicamente | Resuelve el "REQUIERE DECISIÓN" de la spec con una regla que ya existe: no hace falta ficha DEC |
| P2 | Columna de fecha `ntf_create_at` (convención de autoría), no `ntf_created_at`. Orden por `ntf_id` descendente (crece con el tiempo) | Una sola convención de nombres |
| P3 | `ntf_link` es una ruta interna: CHECK `LIKE '/%' AND NOT LIKE '//%'` | Un enlace de la campana nunca saca de la aplicación |
| P4 | Rutas con la convención del proyecto, no las de la spec: `POST pagination_notifications`, `GET get_unread_count`, `PUT read_notification`, `PUT read_all_notifications`. El proyecto no usa `PATCH` (CORS no lo permite) | Mismo estilo que el resto de la API |
| P5 | Autoservicio: solo `verifyToken`; el destinatario sale de `req.user.useId`. Una notificación ajena responde **404**, igual que una inexistente | ENDPOINT_STANDARD, paso 2; no revela que existe |
| P6 | Marcar leída: una sentencia condicionada (`updateMany` por `ntf_id`, `use_id` y `ntf_read_at` nulo) con `withTransaction`. Sin `Idempotency-Key` (fija un estado final: repetirla no cambia nada) y sin bitácora (no es información funcional, ADR-0002) | ADR-0004, regla 5 |
| P7 | `common/services/notification.service.js`: `createNotifications(tx, items)` dentro de la transacción del caso de uso y `publishNotifications(rows)` **después del commit**; `findUsersWithPermission(perId)` resuelve los destinatarios con el permiso efectivo (perfil + excepciones) para la etapa E | ARCHITECTURE, "Tiempo real": nada se emite dentro de la transacción |
| P8 | `server/socket.js` (junto a `app.js`, STACK) crea el servidor Socket.IO sobre el mismo HTTP; `authenticateHandshake` lee la cookie `token`, verifica el JWT y la sesión viva con `findLiveSession` (lo mismo que `verifyToken`). Sin sesión: error `unauthorized`. Cada socket entra a `user:<useId>` y `session:<sid>`. CORS: `corsOptions.origin` | SECURITY.md, "Socket.IO y CORS" |
| P9 | `common/services/realtime.service.js` guarda la instancia (`setRealtimeServer`) y expone `emitToUser`, `disconnectSession`, `disconnectUser`. Sin instancia (tests, `npm run job`) no hace nada: la notificación queda en la BD y la campana la ve al reconectar o al volver a la pestaña | Los services no importan `socket.js` |
| P10 | Desconexión: inmediata al cerrar sesión, al cambiar la propia contraseña (las demás sesiones) y al restablecerla con código. Para lo que hace un administrador (desactivar, eliminar, cambiar la contraseña de otro) y para las sesiones vencidas, un barrido cada 60 s desconecta los sockets cuya sesión ya no está viva | Un barrido cubre todos los caminos sin tocar cada caso de uso; los tres de `auth` son los que el usuario espera ver al instante |
| P11 | `EMAIL_FAILED`: el manejador de correo agotado (`setEmailFailedHandler`, en `modules/main.emails.js`) crea la notificación para `emo_create_by` (si lo hay) con enlace a `/billing/documents` | Spec, "Bandeja de salida" |
| P12 | El job `notificationCleanup` (12:30 UTC, borra las leídas de más de 90 días) entra en esta etapa, no en la E | La tabla nace con su retención |
| P13 | Cliente: `contexts/SocketContext.jsx` (`SocketProvider`, FRONTEND_STANDARD) dentro de `MainLayout`; ante `unauthorized` llama `refreshSession()` y reconecta una vez. Campana en `layout/MainLayout/Header/NotificationsMenu.jsx`: insignia (tope 99+), panel con las últimas 20 (Popover desde `sm`, diálogo a pantalla completa en el teléfono), "Marcar todas como leídas", aviso breve con el título al llegar una nueva | Spec, "Campana" |
| P14 | Proxy de Vite para `/socket.io` con `ws: true`. En producción el servidor sirve la SPA (mismo origen); un nginx delante necesita los encabezados `Upgrade` | Cookies httpOnly sin CORS en desarrollo |
| P15 | Una sola instancia de PM2 (sin adaptador Redis): se registra en ARCHITECTURE | Spec |

## Fichas

### D1. Dependencias y migración `0036_create_notifications.sql`

- `cd server && npm install socket.io`; `cd client && npm install socket.io-client`.
- Tabla `tbl_notifications` (prefijo `ntf`, libre: verificado), `utf8mb4_0900_ai_ci`:

| Columna | Tipo |
| --- | --- |
| `ntf_id` | int AI PK |
| `use_id` | int NOT NULL, FK `tbl_users` |
| `ntf_type` | varchar(30) NOT NULL, CHECK `IN ('LOT_EXPIRING','LOT_EXPIRED','LOW_STOCK','EMAIL_FAILED')` |
| `ntf_title` | varchar(150) NOT NULL |
| `ntf_body` | varchar(1000) NOT NULL |
| `ntf_link` | varchar(200) NULL, CHECK ruta interna (P3) |
| `ntf_read_at` | datetime NULL |
| autoría | `ntf_create_by`, `ntf_create_at`, `ntf_update_by`, `ntf_update_at` (FK a `tbl_users`) |

- Índice `idx_notifications_user_read (use_id, ntf_read_at, ntf_id)`: lo usan el listado, el filtro "no leídas" y el conteo.
- Aplicar (`npm run db:setup` o el arranque), `npx prisma db pull`, `npx prisma generate`, renombrar relaciones de autoría.
- **Verificación:** `npm run lint`, `npm test`.

### D2. `notification.service.js` y `realtime.service.js` (servidor, `common/services`)

- `NOTIFICATION_TYPES`, `NOTIFICATION_EVENT = "notification:new"`, `toNotificationDto(row)` → `{ ntfId, type, title, body, link, readAt, createdAt }`.
- `createNotifications(tx, [{ useId, type, title, body, link }])`: rechaza el cliente global (como `enqueueEmail`), recorta título y texto a su largo, devuelve las filas.
- `publishNotifications(rows)`: `emitToUser(row.use_id, NOTIFICATION_EVENT, dto)` por fila; nunca lanza.
- `findUsersWithPermission(perId)`: usuarios activos con el permiso efectivo (`combineEffective`).
- `deleteOldReadNotifications({ now })`: borra leídas con `ntf_read_at` de hace más de 90 días; devuelve `{ deleted }`.
- **Tests:** cliente global rechazado, recorte, emisión por usuario, permiso por perfil y negado por excepción, borrado con la fecha correcta.

### D3. Módulo `app/notifications` (servidor)

- Rutas (P4), solo `verifyToken`; validación: `first`/`rows` (`paginationRules`), `unread` booleano opcional; `ntfId` entero ≥ 1.
- `paginationNotifications({ useId, unread, first, rows })` con `paginate`, orden `ntf_id desc`; `getUnreadCount({ useId })` → `{ count }`; `readNotification({ ntfId, ctx })` (P6, 404 si cuenta 0 y no es suya); `readAllNotifications({ ctx })` → `{ updated }`.
- Montar en `main.routes.js` como `/app/notifications`, antes de `/app`.
- **Tests:** solo las del usuario, ajena → 404, ya leída → 200 sin cambiar, el id del body no cambia el destinatario.

### D4. Socket.IO (servidor)

- `server/socket.js`: `createSocketServer(httpServer)`, `authenticateHandshake(socket, next)` (P8), salas, barrido de 60 s (P10). `server.js` lo crea tras `listen` y lo cierra al apagar.
- `auth.service.js`: `disconnectSession(sid)` tras el logout; `disconnectUser(useId, { exceptSid })` tras cambiar la propia contraseña; `disconnectUser(useId)` tras restablecerla.
- **Tests:** handshake sin cookie, con JWT inválido, con sesión muerta → `unauthorized`; con sesión viva entra a las dos salas; el barrido desconecta solo las muertas.

### D5. Correo fallido y limpieza

- `modules/main.emails.js`: `setEmailFailedHandler` → notificación `EMAIL_FAILED` a `emo_create_by` ("No se pudo enviar un correo" / "«<asunto>» a <para> no se envió tras 5 intentos: <error>"), publicada después del commit.
- `cron/index.js`: job `notificationCleanup` (`CRON_NOTIFICATION_CLEANUP`, `30 12 * * *`).
- **Tests:** sin autor no crea nada; con autor crea y publica.

### D6. Cliente: API, `SocketProvider` y campana

- `api/requests/notificationsApi.js` (cuatro llamadas).
- `contexts/SocketContext.jsx` (P13); `vite.config.js` (P14).
- `NotificationsMenu.jsx` en el `Header`, antes del cambio de tema. Ícono por tipo, "hace X" con `date-fns` (`es`), no leída en negrita con punto. Tocar una: marca leída y navega a su enlace.
- Al recibir `notification:new`: sube la insignia, la agrega arriba si el panel está abierto, `toast.info(title)`. Al reconectar y al volver a la pestaña: pide el conteo.
- **Verificación:** lint, build; en el navegador a 360/390 px: insignia, panel, marcar una y todas, sin scroll horizontal; notificación creada en la BD y emitida aparece sin recargar; en otra cuenta, no.

### D7. Documentación

- `PROJECT_STATE` (Implementado / No implementado), `ARCHITECTURE` (tiempo real, módulo, una instancia, nginx), `STACK` (dependencias, `socket.js`, servicios), `TECHNICAL_DEBT` (cerrar la fila de Socket.IO), `database/migrations/README.md` (invariantes nuevas), estado de este desglose y de la spec.
