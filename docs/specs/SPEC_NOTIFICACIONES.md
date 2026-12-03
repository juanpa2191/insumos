# Spec: correo y notificaciones

> **Aprobada** (2026-12-02): dependencias, tablas y las propuestas de las preguntas abiertas (avisos solo en la campana, envío solo con el botón, existencia mínima la fija quien edita productos). Sin cuenta SMTP todavía: modo vista previa. Etapa A: [desglose](DESGLOSE_CORREO_ETAPA_A.md), implementada. Etapa B: [desglose](DESGLOSE_CORREO_ETAPA_B.md), implementada (el historial de envíos va en el diálogo: no hay pantalla de detalle). Etapa C: [desglose](DESGLOSE_CORREO_ETAPA_C.md), implementada. Etapa D: [desglose](DESGLOSE_NOTIFICACIONES_ETAPA_D.md), implementada (rutas con la convención del proyecto en lugar de `PATCH`; `tbl_notifications` como registro transitorio, sin DEC nueva). Etapa E: [desglose](DESGLOSE_NOTIFICACIONES_ETAPA_E.md), implementada (`prd_min_stock` entero, no decimal; el cruce del mínimo se evalúa bajo el bloqueo de la transacción y se publica después del commit). Plantilla: [`FEATURE_SPEC`](../../engineering/templates/FEATURE_SPEC.md). Sale de la deuda técnica (envío de la cuenta de cobro, recuperación de contraseña, notificaciones y cron) y de las decisiones del usuario de esta fecha. Agrega **tres dependencias** (`nodemailer`, `socket.io` + `socket.io-client`, `node-cron`) y **cambios de BD**: requiere aprobación explícita ([`AGENT_WORKFLOW`](../../engineering/AGENT_WORKFLOW.md), paso 6). El desglose en fichas se escribe al aprobarla.

## Objetivo

1. Que el sistema **envíe correos**: la cuenta de cobro al cliente con su PDF, y el código para recuperar la contraseña.
2. Que los usuarios reciban **avisos dentro de la aplicación** (campana en el encabezado, en tiempo real): lotes por vencer o vencidos con existencia, y productos que bajaron de su existencia mínima.

## Decisiones del usuario (2026-12-02)

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | Alcance: cuenta de cobro por correo, recuperar contraseña, campana en la app y avisos automáticos | Las cuatro piezas, en etapas (ver "Etapas") |
| 2 | **Correo genérico mientras tanto** | SMTP por variables de entorno; cambiar al correo del dominio después es solo cambiar `server/.env`. En desarrollo, sin SMTP configurado, los correos no salen: se guardan para verlos (ver "Correo") |
| 3 | Eventos: **lotes por vencer** y **existencia baja** | La existencia baja necesita una existencia mínima por producto, que hoy no existe (columna nueva) |
| 4 | **Tiempo real con Socket.IO** | La campana se actualiza al instante; se implementa la sección "Tiempo real" de [`ARCHITECTURE`](../../engineering/ARCHITECTURE.md) |

## Etapas

Cada etapa se entrega verificada antes de la siguiente.

| Etapa | Qué | Depende de |
| --- | --- | --- |
| **A. Correo base** | `nodemailer`, servicio de correo, bandeja de salida con reintentos, variables de entorno | — |
| **B. Cuenta de cobro por correo** | Botón "Enviar por correo", plantilla, PDF adjunto, historial de envíos | A |
| **C. Recuperar contraseña** | DEC-004 tal como está decidida: pantalla en el login, código por correo | A |
| **D. Notificaciones y tiempo real** | `tbl_notifications`, Socket.IO, campana | — (puede ir en paralelo con B y C) |
| **E. Avisos automáticos** | `node-cron`, aviso diario de vencimientos; existencia mínima por producto y aviso al cruzarla | D |
| **F. Notificaciones push** | Web Push (`web-push`), `tbl_push_subscriptions`, interruptor por dispositivo en la campana; pedido y decidido por el usuario el 2026-12-02. [Desglose](DESGLOSE_NOTIFICACIONES_ETAPA_F.md) | D; para iPhone y producción, la PWA ([`SPEC_PWA`](SPEC_PWA.md)) |

## Correo (etapa A)

### Configuración

Variables nuevas en `server/.env.template` (vacías por defecto):

| Variable | Ejemplo con un Gmail genérico |
| --- | --- |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | `insumos.notificaciones@gmail.com` |
| `SMTP_PASS` | contraseña de aplicación de Google (la cuenta necesita verificación en dos pasos) |
| `MAIL_FROM` | `Insumos Médicos <insumos.notificaciones@gmail.com>` |

- **Sin `SMTP_HOST`** el correo queda en modo **vista previa**: no sale nada, el mensaje se escribe en `server/logs/mail/<fecha>-<id>.html` (con sus adjuntos) y se registra en el log. En desarrollo es lo normal; en producción el arranque registra una advertencia y la interfaz muestra "El envío de correo no está configurado" en lugar del botón.
- Límite de un Gmail genérico: unos 500 correos al día. Alcanza para el volumen actual; con el correo del dominio o un servicio transaccional se cambia solo el `.env`.

### Servicio y bandeja de salida

- `server/src/common/services/mail.service.js`: `sendMail({ to, cc, subject, html, text, attachments })`. Único lugar que conoce `nodemailer`.
- **Bandeja de salida** `tbl_email_outbox` (prefijo `emo`): un correo de negocio se **encola dentro de la transacción** del caso de uso y se **envía después del commit**. Así un fallo del SMTP nunca deshace la operación, y queda constancia de qué se envió, a quién y cuándo.

| Columna | Regla |
| --- | --- |
| `emo_id` | int AI |
| `emo_kind` | varchar(30), CHECK: `CHARGE_ACCOUNT` (después: otros) |
| `emo_ref_id` | int: el documento que se envía (`bdo_id` para `CHARGE_ACCOUNT`) |
| `emo_to`, `emo_cc` | varchar(400): direcciones separadas por coma, validadas |
| `emo_subject` | varchar(200) |
| `emo_state` | varchar(10), CHECK: `PENDING` · `SENT` · `FAILED` |
| `emo_attempts` | tinyint, tope 5 |
| `emo_last_error` | varchar(500), nulo: el mensaje del SMTP, sin credenciales |
| `emo_sent_at` | datetime, nulo; CHECK: no nulo ⇔ `SENT` |
| autoría | estándar (`emo_created_by` = quien pidió el envío) |

- El cuerpo y el adjunto **no se guardan**: se arman al enviar desde el documento, que ya es inmutable (copias del emisor y del cliente).
- Tras el commit se procesa el correo encolado en el momento. Un job cada 5 minutos reintenta los `PENDING` y los `FAILED` con menos de 5 intentos (espera creciente). Al quinto fallo queda `FAILED` y se notifica a quien lo pidió (etapa D).
- **El código de recuperación no pasa por la bandeja**: guardarlo sería guardar el código en claro (DEC-004 solo guarda su hash). Se envía directo después de responder, sin reintento (vence en 15 minutos); un fallo queda en el log.

## Cuenta de cobro por correo (etapa B)

- **Botón "Enviar por correo"** en el detalle de la cuenta de cobro y en su fila del listado, solo si está **emitida** (no en anulada).
- Diálogo: **Para** prellenado con `cus_email` del cliente (editable, hasta 3 direcciones); casilla **"Copia a la empresa"** (marcada) que pone `COMPANY_EMAIL` de los parámetros en copia. Sin correo del cliente, el campo queda vacío y es obligatorio.
- **Asunto:** `Cuenta de cobro CC-6325 — <nombre comercial>`. **Cuerpo:** plantilla HTML sencilla con estilos en línea (saludo, número, fecha, total, vencimiento, cuenta bancaria, contacto de la empresa) y texto plano equivalente. Logo como imagen incrustada si está cargado. **Adjunto:** el mismo PDF de `getDocumentPdf` (`CC-6325.pdf`).
- Se puede **reenviar**: cada envío es una fila nueva. El detalle muestra el **historial de envíos** (fecha, destinatarios, estado, quién lo envió).
- Permiso nuevo `billing.documents.sendEmail` (**603**). Idempotencia por clave como los demás POST. Bitácora del documento: "enviada por correo a …".
- Endpoint: `POST /api/billing/documents/:id/send_email` → `202` con la fila de la bandeja; `GET /api/billing/documents/:id/emails` → historial.

## Recuperar contraseña (etapa C)

Tal como está decidida en [DEC-004](../../engineering/decisiones/DEC-004-recuperacion-contrasena.md) (código de 6 dígitos, 15 minutos, hash HMAC, 5 intentos, uno por usuario, respuesta idéntica exista o no el correo, levanta el bloqueo y cierra las sesiones). Se agrega solo lo que falta:

- Tabla `tbl_password_resets` según DEC-004.
- `POST /api/auth/forgot_password` (correo) y `POST /api/auth/reset_password` (correo, código, contraseña nueva), públicos, con el limitador de peticiones del login.
- Pantalla: enlace "¿Olvidaste tu contraseña?" en el login → paso 1 (correo) → paso 2 (código y contraseña nueva, con las mismas reglas de contraseña del cambio propio).
- Sin SMTP configurado (modo vista previa), el código queda en `server/logs/mail/`: sirve para probar en desarrollo.

## Notificaciones y tiempo real (etapa D)

### Datos: `tbl_notifications` (prefijo `ntf`)

| Columna | Regla |
| --- | --- |
| `ntf_id` | int AI |
| `use_id` | FK → `tbl_users`: el destinatario. Cada usuario ve solo las suyas |
| `ntf_type` | varchar(30), CHECK: `LOT_EXPIRING` · `LOT_EXPIRED` · `LOW_STOCK` · `EMAIL_FAILED` |
| `ntf_title` | varchar(150) |
| `ntf_body` | varchar(1000) |
| `ntf_link` | varchar(200), nulo: ruta del cliente que abre al hacer clic (p. ej. existencias filtradas por "Por vencer") |
| `ntf_read_at` | datetime, nulo |
| `ntf_created_at` | datetime |

- Sin las seis columnas de autoría ni eliminación lógica: la crea el sistema y la "elimina" su dueño al leerla. **Decidido** (desglose D, P1): es un registro transitorio de [`DATABASE_STANDARD`](../../engineering/standards/DATABASE_STANDARD.md) ("Tablas exentas"), con las cuatro columnas de creación y actualización, como `tbl_sessions`.
- Se borran las leídas con más de 90 días (job diario).
- Índice (`use_id`, `ntf_read_at`, `ntf_created_at`).

### Destinatarios

Los usuarios **activos** con el permiso efectivo que da acceso a lo que avisa (perfil + excepciones, `effectivePermissions.service`):

| Aviso | Permiso del destinatario |
| --- | --- |
| Lotes por vencer o vencidos, existencia baja | `inventory.stock.view` (400) |
| Correo fallido | Quien pidió el envío |

### API (`app/notifications`, de autoservicio: solo sesión, sin permiso)

| Método y ruta | Qué |
| --- | --- |
| `GET /api/app/notifications` | Las del usuario, paginadas, más recientes primero; filtro "no leídas" |
| `GET /api/app/notifications/unread_count` | Conteo para la insignia |
| `PATCH /api/app/notifications/:id/read` | Marca una (solo si es del usuario: si no, 404) |
| `PATCH /api/app/notifications/read_all` | Marca todas |

### Tiempo real

- `socket.io` en el servidor sobre el mismo servidor HTTP; **handshake con la cookie del access token** (mismo JWT y misma verificación de sesión que `authjwt.middleware`). Sin sesión válida, se rechaza la conexión.
- Cada conexión entra a `user:<useId>` y `session:<sid>`. Se emite `notification:new` (con la notificación) **después del commit**, nunca dentro de la transacción.
- Al cerrar la sesión o al revocarse, se desconectan los sockets de `session:<sid>`.
- Cliente: `socket.io-client`, una conexión por pestaña abierta tras el login, reconexión automática; al reconectar pide `unread_count` (pudo perderse un evento).
- **Supuesto**: el servidor corre en **una sola instancia** de PM2. Con varias haría falta un adaptador (Redis). Se registra en `ARCHITECTURE`.
- CORS del socket: el mismo origen permitido de `cors.config.js`.

### Campana (cliente)

- Ícono de campana en `client/src/layout/MainLayout/Header/Header.jsx`, junto al menú del usuario, con insignia de no leídas (tope "99+").
- Al tocarla: panel con las últimas 20 (en el teléfono, a pantalla completa), cada una con ícono por tipo, título, texto, hace cuánto, y marca de no leída; clic → marca leída y navega a `ntf_link`. Botón "Marcar todas como leídas".
- Llega una nueva → la insignia sube y un aviso breve (snackbar) con el título.
- Diseño para el teléfono primero, probado a 360 y 390 px.

## Avisos automáticos (etapa E)

### Procesos programados

- `node-cron` según [`ARCHITECTURE`](../../engineering/ARCHITECTURE.md), "Procesos automáticos": `server/src/cron/index.js`, horarios en UTC.
- `ARCHITECTURE` dice que los jobs no arrancan en `development`. Se mantiene, y se agrega `npm run job -- <nombre>` para correr uno a mano al probar.

| Job | Horario (UTC) | Qué hace |
| --- | --- | --- |
| `emailOutbox` | cada 5 min | Reintenta correos pendientes o fallidos (etapa A) |
| `lotExpiry` | 12:00 (7:00 a. m. en Colombia) | Aviso de vencimientos |
| `notificationCleanup` | 12:30 | Borra notificaciones leídas de más de 90 días |

### Lotes por vencer y vencidos

- Revisa los lotes **con existencia** cuyo vencimiento cae dentro del umbral del parámetro "Meses de aviso antes del vencimiento" (hoy 6), o ya pasó. Misma regla que `expiryState` de existencias.
- **Un lote avisa una vez por etapa**: al entrar en "por vencer" y al vencer. Columnas nuevas en `tbl_inventory_lots`: `lot_expiring_notified_at`, `lot_expired_notified_at` (datetime, nulo).
- **Un resumen por corrida**, no una notificación por lote: "5 lotes entraron en aviso de vencimiento" con hasta 10 líneas (producto, lote, fecha, existencia) y enlace a existencias filtradas. Igual para vencidos.

### Existencia baja

- Columna nueva `prd_min_stock` (decimal, nulo) en `tbl_products`: **nula = sin aviso**. Se edita en el formulario del producto (permiso `admin.products.edit`).
- El aviso sale **cuando la existencia total del producto cruza el mínimo hacia abajo** (antes > mínimo, después ≤ mínimo), no cada día: se evalúa después del commit de despachar una venta y de anular una compra (y de los ajustes de inventario cuando existan). "Existencias" muestra además un filtro "Bajo el mínimo".

## Relación con lo existente

- Cierra las entradas de deuda de correo de la cuenta de cobro, recuperación de contraseña y "Socket.IO, notificaciones y cron".
- `ARCHITECTURE`: integraciones (SMTP), tiempo real y procesos automáticos dejan de estar "al agregar". `PROJECT_STATE` se actualiza al cerrar cada etapa.
- DEC nuevas: bandeja de salida (correo después del commit), excepción de autoría en `tbl_notifications`.

## Criterios de aceptación

- Sin SMTP, enviar una cuenta de cobro deja el HTML y el PDF en `server/logs/mail/` y la fila `SENT` en modo vista previa; con SMTP, el correo llega con el PDF adjunto.
- Un SMTP caído no deshace nada: el envío queda `FAILED`, se reintenta, y al quinto intento quien lo pidió recibe la notificación.
- Una cuenta anulada no se puede enviar (409); sin el permiso 603, 403; reintento con la misma clave, un solo envío.
- Recuperación: los criterios de DEC-004 (correo inexistente responde igual, 6.º intento rechazado, código viejo inválido tras pedir otro, sesiones cerradas).
- Socket sin cookie válida: rechazado. Una notificación aparece en otra pestaña del mismo usuario sin recargar, y nunca en la de otro usuario.
- Un usuario no puede leer ni marcar notificaciones ajenas (404).
- `lotExpiry` corrido dos veces seguidas no duplica avisos.
- Despachar una venta que deja el producto en su mínimo avisa una vez; otra venta del mismo producto ya bajo el mínimo no vuelve a avisar.

## Fuera de alcance

- Preferencias por usuario (silenciar tipos de aviso).
- Avisos por correo de vencimientos y existencia baja (ver preguntas).
- Cuentas de cobro vencidas sin pagar: dependen de pagos y cartera (SPEC_COBRO, etapa 3).
- Seguimiento de aperturas o rebotes del correo (necesita un servicio transaccional).

## Preguntas abiertas

1. **¿Los avisos de vencimiento y existencia baja también por correo?** Propuesta: no en esta entrega (solo campana); se agrega después como resumen diario.
2. **¿Enviar la cuenta de cobro automáticamente al emitirla**, o solo con el botón? Propuesta: solo con el botón.
3. **¿Quién fija la existencia mínima** y en qué unidad? Propuesta: quien edita productos, en la misma unidad de la existencia.
4. **Correo genérico**: ¿ya existe la cuenta, o se crea una nueva para el sistema? Mientras tanto se trabaja en modo vista previa.
