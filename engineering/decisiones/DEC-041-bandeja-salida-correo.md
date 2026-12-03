# DEC-041 — El correo de negocio se encola en la transacción y se envía después del commit

**Fecha:** 2026-12-02 · **Tipo:** Obligatoria · **ADR:** [0004](../adr/0004-integridad-transaccional.md)

## Contexto

El sistema empieza a enviar correos ([SPEC_NOTIFICACIONES](../../docs/specs/SPEC_NOTIFICACIONES.md)): la cuenta de cobro al cliente y, después, otros. Enviar dentro de la transacción la deja abierta durante una llamada de red, y un fallo del SMTP desharía la operación. Enviar después del commit sin dejar registro pierde el correo si el proceso cae, y no deja constancia de qué se envió.

## Decisión

- **Bandeja de salida** `tbl_email_outbox`: el caso de uso encola el correo con `enqueueEmail(tx, …)` **en su transacción**, y después del commit llama a `dispatchEmail(emoId)`.
- Estados `PENDING` → `SENDING` → `SENT` | `FAILED`. **Reserva atómica** (`updateMany` condicionado): el envío inmediato y el job `emailOutbox` nunca envían el mismo correo dos veces. Una reserva de más de 10 minutos se retoma.
- **El SMTP nunca se llama dentro de una transacción.** Reservar y cerrar son dos transacciones cortas de `withTransaction`.
- **Hasta 5 intentos**, con esperas de 1, 5, 15 y 60 minutos. Al quinto fallo se llama al manejador de fallos (`setEmailFailedHandler`).
- **El cuerpo y los adjuntos no se guardan**: cada `emo_kind` registra un constructor (`registerEmailKind`) que los arma desde `emo_ref_id` al enviar. El tipo se declara en `EMAIL_KINDS` y en el CHECK `ck_email_outbox_kind`.
- **Modo vista previa**: sin `SMTP_HOST` no sale nada; el mensaje real se guarda en `server/logs/mail/` (`.eml` y `.html`) y la fila queda `SENT` con `emo_preview = 1`.
- **Excepción a DATABASE_STANDARD, regla 4 y 5**: `tbl_email_outbox` es evidencia de envío, no se edita ni se borra. Lleva solo `emo_create_by/_at` y `emo_update_by/_at` (`emo_update_by` en `NULL` cuando actúa el sistema), sin `sta_id` ni columnas de borrado.

## Descartado

- **Enviar dentro de la transacción**: la retiene segundos y un SMTP caído deshace la operación de negocio.
- **Guardar el HTML y el PDF en la fila**: duplica en la BD un documento que ya es inmutable.
- **Una cola externa (Redis, BullMQ)**: dependencia e infraestructura nuevas para un volumen de decenas de correos al día.
- **Pasar por la bandeja el código de recuperación de contraseña**: guardaría el código en claro (DEC-004 solo guarda su hash). Se envía directo con `sendMail` y no se reintenta.

## Qué implica

- Un correo de negocio nuevo: valor en `EMAIL_KINDS`, migración que amplía `ck_email_outbox_kind`, constructor del módulo dueño registrado en `modules/main.emails.js` (lo cargan `server.js` y `src/cron/index.js`), `enqueueEmail` en la transacción y `dispatchEmail` después del commit.
- Nadie importa `nodemailer` fuera de `mail.service.js`.

## Dónde

`server/src/common/services/mail.service.js` · `server/src/common/services/emailOutbox.service.js` · `server/src/cron/index.js` · `server/src/modules/main.emails.js` (registro de constructores) · `database/migrations/0033_create_email_outbox.sql` · `server/test/common/services/mail.service.test.js` · `server/test/common/services/emailOutbox.service.test.js`
