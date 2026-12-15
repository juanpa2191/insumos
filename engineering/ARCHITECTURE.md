# Arquitectura de referencia

Cómo está construido un sistema que sigue esta plantilla. **Estado verificado en el código al 2026-12-01.** Lo marcado *(al agregar)* es parte de la arquitectura de referencia pero todavía no está en el código de la plantilla: se construye como se describe cuando un proyecto lo necesite. El inventario de paquetes y carpetas está en [`STACK.md`](STACK.md).

## Piezas

```text
                 navegador
                     │  cookies httpOnly (token 15 min + refresh_token 7 días)
                     ▼
┌──────────────── client/ ────────────────┐
│ React 19 + Vite · MUI 7                  │
│ diseño Dandelion Pro (DEC-038)           │
│ react-router 7 · axios (httpCliente)     │
│ socket.io-client (SocketProvider)        │
└──────────────┬──────────────────────────┘
               │ /api/*  y /socket.io
               ▼
┌──────────────── server/ ────────────────┐
│ Express 4 (ESM) · Socket.IO (socket.js)  │
│ modules/  → routes · validation ·        │
│             controller · service         │
│ common/   → middlewares, servicios       │
│             transversales, utilidades    │
│ Prisma 7 (adapter mariadb) — único       │
│ acceso a datos                           │
└──────────────┬──────────────────────────┘
               ▼
        MySQL 8+ (UTC) — bdtemplate.sql + migrations/

```

Monolito sobre una sola base de datos: la atomicidad se resuelve con transacciones locales, sin sagas ni compensaciones ([ADR-0004](adr/0004-integridad-transaccional.md)). Integraciones externas (correo, almacenamiento de archivos, colas): se listan aquí **solo** las que existen en el código.

| Integración | Cómo | Referencia |
| --- | --- | --- |
| Correo (SMTP) | `nodemailer` solo en `common/services/mail.service.js`. Los correos de negocio pasan por la bandeja de salida `tbl_email_outbox`: se encolan en la transacción y se envían después del commit, con reintentos. Sin `SMTP_HOST`, modo vista previa (`server/logs/mail/`) | [DEC-041](decisiones/DEC-041-bandeja-salida-correo.md) |
| Buzón de facturas (IMAP) | `imapflow` solo en `purchasing/receivedInvoices/invoiceMailbox.js`, en solo lectura. El job `invoiceMail` y el botón "Revisar correo" dejan las facturas electrónicas por verificar. Sin credencial, apagado | [DEC-045](decisiones/DEC-045-buzon-facturas-recibidas.md) |

## Camino de una petición

```text
app.js: helmet → httpLogger → CORS (allowlist) → body parsers → cookie-parser → compression
        → limpieza de entrada → subida de archivos → estáticos de la SPA → rate limit → /api
router: verifyToken → requirePermission(perId) → schema → validate → controller
controller: arma el contexto desde req.user y llama al service; errores con next(err)
service: regla de negocio; escribe en withTransaction / withLockedTransaction,
         audita con writeAudit(tx) en la misma transacción
error.middleware: traduce el error a HTTP (400/403/404/409/422/503/500)
```

El pipeline del router es obligatorio: [`ENDPOINT_STANDARD.md`](standards/ENDPOINT_STANDARD.md). El manejador de errores (`createErrorMiddleware`, con los mensajes de `modules/main.uniques.js`) va siempre al final de `app.js`. Una ruta `/api/*` inexistente responde 404 JSON antes del fallback de la SPA.

## Servicios transversales (`server/src/common/`)

| Pieza | Qué garantiza | Decisión |
| --- | --- | --- |
| `middlewares/authjwt.middleware.js` (`verifyToken`) | Firma válida, sesión viva en `tbl_sessions`, usuario activo | [DEC-002](decisiones/DEC-002-sesiones-access-refresh.md) |
| `middlewares/requirePermission.middleware.js` + `services/effectivePermissions.service.js` | Permiso efectivo resuelto en cada petición | [ADR-0003](adr/0003-autorizacion-permisos.md), [DEC-026](decisiones/DEC-026-permisos-usuario-conceder-negar.md) |
| `middlewares/validate.middleware.js` | Corta con 400 si el esquema de `express-validator` falla | [`ENDPOINT_STANDARD`](standards/ENDPOINT_STANDARD.md) |
| `services/transaction.service.js` | `REPEATABLE READ`, bloqueo primero y en orden fijo, espera de 3 s, reintento acotado | [DEC-012](decisiones/DEC-012-transacciones-bloqueos.md), [DEC-015](decisiones/DEC-015-reintento-interbloqueo.md) |
| `services/idempotency.service.js` (`runIdempotent`) | Creación y transición idempotentes por `Idempotency-Key` | [DEC-016](decisiones/DEC-016-idempotencia-por-clave.md) |
| `services/audit.service.js` (`writeAudit`) | Bitácora `tbl_audit_log` dentro de la transacción | [DEC-007](decisiones/DEC-007-bitacora-funcional.md) |
| `services/session.service.js` | Sesiones, rotación del refresh, revocación | [DEC-002](decisiones/DEC-002-sesiones-access-refresh.md) |
| `services/master.service.js` + `utils/masterRouter.utils.js` *(al agregar)* | Catálogos declarativos (`defineMaster`) | [DEC-020](decisiones/DEC-020-patron-maestro-servidor.md) |
| `services/export.service.js` *(al agregar)* | Reportes Excel y PDF de listados | [DEC-027](decisiones/DEC-027-reportes-listados.md) |
| `utils/pagination.utils.js` (`paginate`) | Todo listado paginado, tope de 100; filtros en `AND` | [DEC-013](decisiones/DEC-013-paginacion.md), [DEC-022](decisiones/DEC-022-filtros-listados.md) |
| `utils/money.utils.js` *(al agregar)* | Aritmética decimal exacta y un solo redondeo | [DEC-024](decisiones/DEC-024-aritmetica-monetaria.md) |
| `middlewares/error.middleware.js` + `utils/dbErrors.utils.js` | Mensajes seguros; códigos de Prisma y MySQL a HTTP | [`ERROR_HANDLING_STANDARD`](standards/ERROR_HANDLING_STANDARD.md) |
| `constants/permissions.constants.js` | Catálogo único de `per_id`; el cliente lo lee con `get_catalog` | [ADR-0003](adr/0003-autorizacion-permisos.md) |
| `constants/status.constants.js` | Estados de visibilidad por clave simbólica, verificados al arrancar | [DEC-025](decisiones/DEC-025-estados-clave-simbolica.md) |
| `constants/uniqueConstraints.constants.js` + `modules/main.uniques.js` | Mensaje de cada índice `UNIQUE` para el 409, declarado por cada módulo en `<módulo>.uniques.js` | [DEC-036](decisiones/DEC-036-mensajes-duplicado-unique.md) |

## Módulos base

Los que trae la plantilla full-stack antes del dominio:

| Servidor (`server/src/modules/`) | Cliente (`client/src/views/`) | Nivel |
| --- | --- | --- |
| `auth/` (login, refresh, logout, verify_token, tema, cambio de la propia contraseña; recuperación por correo con código, DEC-004) | `pages/authentication/` (`Login`, `ForgotPassword`), `account/ChangePasswordDialog.jsx` | — |
| `security/users` | `security/users/` | CRUD complejo |
| `security/profiles` | `security/profiles/` | CRUD complejo |
| `security/permissions` (catálogo, permisos por perfil y excepciones por usuario) | `security/profiles/components/ProfilePermissionsDialog.jsx`, `security/users/components/UserPermissionsDialog.jsx` | CRUD complejo (asignaciones) |
| `app/general` (menú) | layout, `dashboard/` | — |
| `app/notifications` | campana del encabezado | CRUD simple, de autoservicio (solo `verifyToken`; cada usuario ve y marca las suyas) |
| `app/health` | — | Público ([DEC-030](decisiones/DEC-030-ci-health-check.md)) |

## Datos

- Tablas base: `tbl_users`, `tbl_profiles`, `tbl_permissions`, `tbl_pages`, `tbl_profile_permissions`, `tbl_page_permissions`, `tbl_user_permissions`, `tbl_status`, `tbl_sessions`, `tbl_login_attempts`, `tbl_audit_log` y `tbl_schema_migrations` (la crea el aprovisionamiento, [DEC-037](decisiones/DEC-037-aprovisionamiento-automatico-desarrollo.md)). `tbl_password_resets` (códigos de recuperación, DEC-004) y `tbl_email_outbox` (bandeja de correo, DEC-041) y `tbl_notifications` (campana, registro transitorio). Al agregar: páginas puntuales por usuario.
- `schema.prisma` se genera por introspección (`prisma db pull`), no con `prisma migrate`.
- Convenciones: prefijo de tres letras por tabla, seis columnas de autoría, eliminación lógica con el estado `DELETED`, UTC. Ver [`DATABASE_STANDARD`](standards/DATABASE_STANDARD.md).

## Tiempo real

Socket.IO sobre el mismo servidor HTTP (`server/socket.js`), con handshake autenticado por la cookie del access token: mismo JWT y misma sesión viva que `verifyToken` (`authenticateHandshake`); sin sesión, error `unauthorized` y el cliente renueva con `refreshSession()` y reconecta una vez. Cada conexión entra a `user:<useId>` y `session:<sid>`; los eventos dirigidos van a esas salas. Los services emiten con `common/services/realtime.service.js` (`emitToUser`), nunca importan `socket.js`; sin servidor de sockets (tests, `npm run job`) no emiten nada y el cliente pide el conteo al reconectar o al volver a la pestaña. Los eventos globales de refresco (`refresh-<módulo>`) no llevan datos. Se emite **después** del commit, nunca dentro de la transacción.

**Notificaciones push** ([desglose F](../docs/specs/DESGLOSE_NOTIFICACIONES_ETAPA_F.md)): `publishNotifications` emite por el socket y, sin esperar, llama a `sendPushNotifications` (`common/services/push.service.js`, librería `web-push`), que envía a los navegadores suscritos (`tbl_push_subscriptions`, ligada a la sesión con `ON DELETE CASCADE`). El servidor hace un POST a cada endpoint: solo se aceptan los servicios de push conocidos (`isAllowedPushEndpoint`). Requiere **HTTPS** en producción y claves VAPID fijas en `server/.env` (cambiarlas anula todas las suscripciones). En el cliente hay un solo service worker: el `sw.js` de la PWA carga `public/push-sw.js`.

- Cerrar sesión, cambiar la propia contraseña y restablecerla desconectan los sockets afectados al instante; para el resto (un administrador desactiva o elimina, la sesión vence) un barrido cada 60 s desconecta los sockets cuya sesión ya no está viva.
- Evento `notification:new`: la notificación recién creada, a `user:<useId>` (SPEC_NOTIFICACIONES, etapa D).
- **Una sola instancia** del servidor (PM2 sin cluster): con varias haría falta un adaptador (Redis).
- Detrás de nginx, `/socket.io` necesita los encabezados `Upgrade` y `Connection` para WebSocket. En desarrollo, Vite reenvía `/socket.io` con `ws: true`.

## Menú y rutas del cliente

El sidebar se arma en runtime desde `tbl_pages` / `tbl_page_permissions` (`GET /app/get_menu`). Las rutas protegidas se declaran en `client/src/routes/MainRoutes.jsx`, con `handle.title` y envueltas en `RequirePermission` con la ruta del permiso `view`. Las migas de pan salen del mismo menú (grupo / página), sin `menu-items/`.

## Procesos automáticos

`server/src/cron/index.js` registra los jobs de `node-cron` (`name`, `schedule` en UTC con su variable `CRON_<JOB>`, `handler`) y `server.js` los arranca con `startCronJobs()`, salvo en `development` y `test`; ahí se corren a mano con `npm run job -- <nombre>`. Jobs: `emailOutbox` (cada 5 min, reintenta la bandeja de correo) y `passwordResetCleanup` (cada hora, borra los códigos de recuperación vencidos hace más de un día) y `notificationCleanup` (12:30 UTC, borra las notificaciones leídas hace más de 90 días) y `lotExpiry` (12:00 UTC, avisa en la campana los lotes con existencia que entraron en aviso de vencimiento o vencieron, una vez por lote y etapa). El aviso de existencia baja no es un job: lo crea la operación que saca unidades (despachar una venta, anular una compra) en su transacción, con el producto bloqueado, y se publica después del commit (`inventory/stock/stockAlerts.js`). Un job que escribe sigue las reglas de un endpoint (transacción de la utilidad, bloqueo, bitácora con autor de sistema). Los procesos de conciliación **reportan, no corrigen** ([ADR-0004](adr/0004-integridad-transaccional.md), decisión 11). Además, `invoiceMail` (cada 10 min, lee el buzón de facturas).

## Arranque

En desarrollo, `server.js` primero aprovisiona la BD (crea la base, aplica `bdtemplate.sql` y las migraciones pendientes) y corre el seed ([DEC-037](decisiones/DEC-037-aprovisionamiento-automatico-desarrollo.md)). En todo entorno, falla y no arranca si falta `JWT_SECRET` o si el catálogo de estados de la BD no coincide con las constantes. Registra `uncaughtException` y `unhandledRejection` y sale, para que PM2 reinicie limpio ([DEC-011](decisiones/DEC-011-endurecimiento-base.md)).
