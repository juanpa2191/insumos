-- 0033_create_email_outbox.sql
-- Qué hace:   crea la bandeja de salida de correo (docs/specs/SPEC_NOTIFICACIONES.md, etapa A, y
--             DESGLOSE_CORREO_ETAPA_A.md, ficha A2). Un correo de negocio se encola en la transacción
--             del caso de uso y se envía después del commit (DEC-041):
--             - emo_state: PENDING → SENDING (reserva) → SENT | FAILED; FAILED con menos de 5 intentos
--               se reintenta cuando vence emo_next_attempt_at.
--             - El cuerpo y los adjuntos no se guardan: se arman al enviar desde emo_kind + emo_ref_id.
--             - Evidencia de envío: no se edita ni se borra. Cuatro columnas de autoría, sin sta_id ni
--               columnas de borrado (excepción registrada en DEC-041).
-- Depende de: tbl_users (bdtemplate.sql).
-- Asume:      la tabla no existe; el prefijo emo está libre.

CREATE TABLE `tbl_email_outbox` (
  `emo_id` int NOT NULL AUTO_INCREMENT,
  `emo_kind` varchar(30) NOT NULL,
  `emo_ref_id` int NOT NULL,
  `emo_to` varchar(400) NOT NULL,
  `emo_cc` varchar(400) DEFAULT NULL,
  `emo_subject` varchar(200) NOT NULL,
  `emo_state` varchar(10) NOT NULL DEFAULT 'PENDING',
  `emo_attempts` tinyint NOT NULL DEFAULT 0,
  `emo_next_attempt_at` datetime DEFAULT NULL,
  `emo_claimed_at` datetime DEFAULT NULL,
  `emo_sent_at` datetime DEFAULT NULL,
  `emo_preview` tinyint(1) NOT NULL DEFAULT 0,
  `emo_message_id` varchar(250) DEFAULT NULL,
  `emo_last_error` varchar(500) DEFAULT NULL,
  `emo_idempotency_key` char(36) DEFAULT NULL,
  `emo_idempotency_hash` char(64) DEFAULT NULL,
  `emo_create_by` int DEFAULT NULL,
  `emo_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `emo_update_by` int DEFAULT NULL,
  `emo_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`emo_id`),
  UNIQUE INDEX `uq_email_outbox_idempotency` (`emo_idempotency_key`),
  INDEX `idx_email_outbox_due` (`emo_state`, `emo_next_attempt_at`),
  INDEX `idx_email_outbox_ref` (`emo_kind`, `emo_ref_id`, `emo_create_at`),
  CONSTRAINT `ck_email_outbox_kind` CHECK (`emo_kind` IN ('CHARGE_ACCOUNT')),
  CONSTRAINT `ck_email_outbox_state` CHECK (`emo_state` IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
  CONSTRAINT `ck_email_outbox_attempts` CHECK (`emo_attempts` BETWEEN 0 AND 5),
  CONSTRAINT `ck_email_outbox_claimed` CHECK (`emo_state` <> 'SENDING' OR `emo_claimed_at` IS NOT NULL),
  CONSTRAINT `ck_email_outbox_sent` CHECK ((`emo_state` = 'SENT') = (`emo_sent_at` IS NOT NULL))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_email_outbox`
  ADD CONSTRAINT `tbl_email_outbox_create_by` FOREIGN KEY (`emo_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_email_outbox_update_by` FOREIGN KEY (`emo_update_by`) REFERENCES `tbl_users` (`use_id`);
