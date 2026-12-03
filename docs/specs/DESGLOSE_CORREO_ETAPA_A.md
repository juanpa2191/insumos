# Desglose en tareas: correo, etapa A (correo base)

**Propuesta aprobada:** [`SPEC_NOTIFICACIONES.md`](SPEC_NOTIFICACIONES.md) (2026-12-02), etapa A: "`nodemailer`, servicio de correo, bandeja de salida con reintentos, variables de entorno".
**Decisiones del usuario (2026-12-02):** se aprueban las dependencias, las tablas y las propuestas de la spec. Avisos solo en la campana; la cuenta de cobro se envía solo con el botón; sin cuenta SMTP todavía: se trabaja en **modo vista previa**.
**Clasificación:** infraestructura transversal (`common/services`, `cron/`), sin pantalla ni endpoint. Primer uso real: etapa B.
**Estado:** implementado (fichas A1–A6, 2026-12-02). Tests unitarios, lint y prueba en vivo contra MySQL en modo vista previa (doble envío simultáneo, fallo y reintento, CHECK de la tabla). Sin envío real por SMTP: falta la cuenta.

## Decisiones del planificador

| # | Decisión | Por qué |
| --- | --- | --- |
| P1 | `node-cron` entra en esta etapa (no en la E) con un solo job, `emailOutbox`, cada 5 minutos | Sin él, un envío fallido no se reintenta nunca |
| P2 | Estados de la bandeja: `PENDING` → `SENDING` → `SENT` / `FAILED`. `SENDING` es la **reserva**: un `updateMany` condicionado (solo `PENDING`/`FAILED` con intentos < 5 y `emo_next_attempt_at` vencido, o `SENDING` con la reserva de más de 10 min) decide quién envía; si cambia 0 filas, otro ya lo tomó | El envío inmediato tras el commit y el job pueden coincidir: así un correo no sale dos veces |
| P3 | El SMTP **nunca** se llama dentro de una transacción. Reservar y cerrar son dos transacciones cortas (`withTransaction`); el envío va entre las dos | Una transacción abierta durante una llamada de red bloquea filas segundos |
| P4 | Espera entre intentos: 1, 5, 15 y 60 minutos. Al quinto fallo queda `FAILED` con `emo_attempts = 5` y se llama `onEmailFailed` (hoy solo registra en el log; la etapa D crea la notificación) | Spec, "Bandeja de salida" |
| P5 | Cuerpo y adjuntos **no se guardan**: cada `emo_kind` registra un **constructor** (`registerEmailKind(kind, build)`) que arma asunto, HTML, texto y adjuntos desde `emo_ref_id` al enviar | El documento ya es inmutable; no se duplica el PDF en la BD |
| P6 | `tbl_email_outbox` lleva cuatro columnas de autoría (creación y actualización), sin `sta_id` ni columnas de borrado: es evidencia de envío, no se edita ni se borra. Excepción registrada en **DEC-041** | DATABASE_STANDARD regla 4 exige seis; el borrado lógico no tiene sentido aquí |
| P7 | Modo vista previa (sin `SMTP_HOST`): `nodemailer` con `streamTransport` arma el mensaje real y se guarda en `server/logs/mail/` como `.eml` (abre en Outlook o Thunderbird con adjuntos) y `.html`. La fila queda `SENT` con `emo_preview = 1` | Se prueba el flujo completo sin cuenta de correo |
| P8 | En producción sin SMTP: advertencia al arrancar; `MAIL.configured` queda en `false` para que la etapa B oculte el botón | Spec |
| P9 | `npm run job -- <nombre>` corre un job una vez (los jobs no arrancan en `development`, ARCHITECTURE) | Probar reintentos en desarrollo |
| P10 | `emo_kind` admite hoy solo `CHARGE_ACCOUNT` (CHECK). Cada etapa que agregue un tipo amplía el CHECK en su migración | Dominio cerrado en la BD (regla 9) |

## Fichas

### A1. Dependencias y variables de entorno

- `cd server && npm install nodemailer node-cron` (se versiona `package-lock.json`).
- `server/.env.template`: bloque "Correo" con `SMTP_HOST`, `SMTP_PORT` (465), `SMTP_SECURE` (true), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, vacíos salvo puerto y seguro, con el comentario del Gmail genérico (contraseña de aplicación).
- `src/common/configs/env.config.js`: `ENV.mail = { host, port, secure, user, pass, from, configured: Boolean(host) }`. Con `host` y sin `MAIL_FROM` → error de arranque "Falta MAIL_FROM…". Puerto inválido → error de arranque.
- **Verificación:** `npm run lint`, `npm test`.

### A2. Migración `0033_create_email_outbox.sql`

`tbl_email_outbox` (prefijo `emo`, libre: verificado), `utf8mb4_0900_ai_ci`:

| Columna | Tipo |
| --- | --- |
| `emo_id` | int AI PK |
| `emo_kind` | varchar(30) NOT NULL, CHECK `IN ('CHARGE_ACCOUNT')` |
| `emo_ref_id` | int NOT NULL |
| `emo_to` | varchar(400) NOT NULL |
| `emo_cc` | varchar(400) NULL |
| `emo_subject` | varchar(200) NOT NULL |
| `emo_state` | varchar(10) NOT NULL DEFAULT 'PENDING', CHECK `IN ('PENDING','SENDING','SENT','FAILED')` |
| `emo_attempts` | tinyint NOT NULL DEFAULT 0, CHECK 0–5 |
| `emo_next_attempt_at` | datetime NULL |
| `emo_claimed_at` | datetime NULL; CHECK `emo_state <> 'SENDING' OR emo_claimed_at IS NOT NULL` |
| `emo_sent_at` | datetime NULL; CHECK `(emo_state = 'SENT') = (emo_sent_at IS NOT NULL)` |
| `emo_preview` | tinyint(1) NOT NULL DEFAULT 0 |
| `emo_message_id` | varchar(250) NULL |
| `emo_last_error` | varchar(500) NULL |
| `emo_idempotency_key` | char(36) NULL, `UNIQUE uq_email_outbox_idempotency` |
| `emo_idempotency_hash` | char(64) NULL |
| `emo_create_by`, `emo_create_at`, `emo_update_by`, `emo_update_at` | estándar, FK a `tbl_users` |

Índices: `idx_email_outbox_due` (`emo_state`, `emo_next_attempt_at`), `idx_email_outbox_ref` (`emo_kind`, `emo_ref_id`, `emo_create_at`).

- `uq_email_outbox_idempotency` en `internal` de `CORE_UNIQUES` (`uniqueConstraints.constants.js`): la tabla no pertenece a un módulo.
- Aplicar (arranque de desarrollo) y `npx prisma db pull`; renombrar las relaciones de autoría (DATABASE_STANDARD, "Relación con Prisma"). Agregar `tbl_email_outbox` a `test/helpers/prisma.mock.js`.
- **Verificación:** `npm run lint`, `npm test`, `npx prisma validate`.

### A3. `src/common/services/mail.service.js`

- `sendMail({ to, cc, subject, html, text, attachments })` → `{ messageId, preview }`. Único archivo que importa `nodemailer`.
- Con `ENV.mail.configured`: transporte SMTP creado una vez (perezoso). Sin él: `streamTransport` + `buffer`, guarda `<AAAAMMDD-HHmmss>-<6 hex>.eml` y `.html` en `server/logs/mail/` y registra la ruta en el log.
- `describeMailError(err)`: mensaje de hasta 500 caracteres, sin la contraseña.
- **Test:** `test/common/services/mail.service.test.js` — vista previa escribe los dos archivos; `describeMailError` recorta y no filtra `SMTP_PASS`.

### A4. `src/common/services/emailOutbox.service.js`

- `EMAIL_KINDS`, `EMAIL_STATES`, `MAX_EMAIL_ATTEMPTS = 5`, `RETRY_DELAYS_MIN = [1, 5, 15, 60]`.
- `registerEmailKind(kind, build)`; `build(refId)` → `{ html, text, attachments }`.
- `enqueueEmail(tx, { kind, refId, to, cc, subject, createdBy, idempotencyKey, idempotencyHash })` → fila. Solo con `tx` (lanza con el cliente global, como `writeAudit`).
- `processEmail(emoId, { now })`: reserva (P2), construye, envía, cierra como `SENT` o como `FAILED` con la siguiente espera (P4). Nunca lanza: devuelve el estado final o `null` si no lo reservó.
- `dispatchEmail(emoId)`: llamada **después del commit**, sin esperar (`setImmediate`), con su error al log.
- `processDueEmails({ now, limit = 20 })`: los vencidos por `idx_email_outbox_due`, uno a uno.
- `onEmailFailed`: punto de enganche (hoy log `warn`).
- **Test:** reserva perdida no envía; éxito → `SENT`; fallo → `FAILED` con intento y siguiente espera; quinto fallo → `onEmailFailed`; tipo sin constructor → fallo registrado; `enqueueEmail` con el cliente global lanza.

### A5. Procesos programados

- `src/cron/index.js`: `CRON_JOBS = [{ name: "emailOutbox", schedule: CRON_EMAIL_OUTBOX o "*/5 * * * *", handler: processDueEmails }]`, `startCronJobs()` (horario UTC, un job no se solapa consigo mismo, error al log) y `runJob(name)`.
- `server.js`: `startCronJobs()` después de `listen`, salvo `development` y `test`; advertencia si `!ENV.mail.configured` en producción.
- `scripts/runJob.js` + script `"job": "node scripts/runJob.js"` en `package.json`.
- **Test:** `test/cron/index.test.js` — nombres únicos, expresiones válidas (`cron.validate`), `runJob` con nombre desconocido lanza.

### A6. Documentación

- `engineering/decisiones/DEC-041-bandeja-salida-correo.md` y su fila en el README de decisiones.
- `ARCHITECTURE.md`: integración SMTP y "Procesos automáticos" implementado. `STACK.md`: dependencias y variables. `PROJECT_STATE.md`. `debt/TECHNICAL_DEBT.md`: la fila de cron se acota (quedan Socket.IO y notificaciones).
