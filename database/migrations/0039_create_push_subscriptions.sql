-- 0039_create_push_subscriptions.sql
-- Qué hace:   crea la tabla de suscripciones a notificaciones push (docs/specs/DESGLOSE_NOTIFICACIONES_ETAPA_F.md,
--             ficha F1):
--             - una fila por navegador suscrito (el endpoint que entrega el servicio de push es único);
--             - cuelga de la sesión con ON DELETE CASCADE: cerrar sesión, cambiar o restablecer la contraseña o
--               limpiar sesiones vencidas borra la suscripción, sin código extra;
--             - el endpoint es siempre https (además, el servidor solo acepta servicios de push conocidos);
--             - registro transitorio (DATABASE_STANDARD, "Tablas exentas"): sin estado ni borrado lógico, cuatro
--               columnas de creación y actualización (el propio usuario).
-- Depende de: tbl_users y tbl_sessions (bdtemplate.sql).
-- Asume:      la tabla no existe; el prefijo psu está libre.

CREATE TABLE `tbl_push_subscriptions` (
  `psu_id` int NOT NULL AUTO_INCREMENT,
  `use_id` int NOT NULL,
  `ses_id` int NOT NULL,
  `psu_endpoint` varchar(500) NOT NULL,
  `psu_p256dh` varchar(100) NOT NULL,
  `psu_auth` varchar(50) NOT NULL,
  `psu_user_agent` varchar(255) DEFAULT NULL,
  `psu_create_by` int DEFAULT NULL,
  `psu_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `psu_update_by` int DEFAULT NULL,
  `psu_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`psu_id`),
  UNIQUE INDEX `uq_push_subscriptions_endpoint` (`psu_endpoint`),
  -- Envío a los destinatarios de un aviso y tope de suscripciones por usuario.
  INDEX `idx_push_subscriptions_user` (`use_id`, `psu_id`),
  CONSTRAINT `ck_push_subscriptions_endpoint` CHECK (`psu_endpoint` LIKE 'https://%')
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_push_subscriptions`
  ADD CONSTRAINT `tbl_push_subscriptions_use_id` FOREIGN KEY (`use_id`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_push_subscriptions_ses_id` FOREIGN KEY (`ses_id`) REFERENCES `tbl_sessions` (`ses_id`) ON DELETE CASCADE,
  ADD CONSTRAINT `tbl_push_subscriptions_create_by` FOREIGN KEY (`psu_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_push_subscriptions_update_by` FOREIGN KEY (`psu_update_by`) REFERENCES `tbl_users` (`use_id`);
