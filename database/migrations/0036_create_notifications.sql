-- 0036_create_notifications.sql
-- Qué hace:   crea la tabla de notificaciones de la campana (docs/specs/SPEC_NOTIFICACIONES.md, etapa D, y
--             DESGLOSE_NOTIFICACIONES_ETAPA_D.md, ficha D1):
--             - una fila por destinatario; cada usuario ve y marca solo las suyas;
--             - tipo cerrado por CHECK; el enlace es siempre una ruta interna de la aplicación;
--             - registro transitorio (DATABASE_STANDARD, "Tablas exentas"): sin estado ni borrado lógico, se borra
--               físicamente (job notificationCleanup, leídas de más de 90 días); cuatro columnas de autoría,
--               ntf_create_by en NULL (la crea el sistema) y ntf_update_by = el destinatario al marcarla leída.
-- Depende de: tbl_users (bdtemplate.sql).
-- Asume:      la tabla no existe; el prefijo ntf está libre.

CREATE TABLE `tbl_notifications` (
  `ntf_id` int NOT NULL AUTO_INCREMENT,
  `use_id` int NOT NULL,
  `ntf_type` varchar(30) NOT NULL,
  `ntf_title` varchar(150) NOT NULL,
  `ntf_body` varchar(1000) NOT NULL,
  `ntf_link` varchar(200) DEFAULT NULL,
  `ntf_read_at` datetime DEFAULT NULL,
  `ntf_create_by` int DEFAULT NULL,
  `ntf_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `ntf_update_by` int DEFAULT NULL,
  `ntf_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`ntf_id`),
  -- Listado del usuario (orden por ntf_id), filtro "no leídas" y conteo de la insignia.
  INDEX `idx_notifications_user_read` (`use_id`, `ntf_read_at`, `ntf_id`),
  CONSTRAINT `ck_notifications_type` CHECK (`ntf_type` IN ('LOT_EXPIRING', 'LOT_EXPIRED', 'LOW_STOCK', 'EMAIL_FAILED')),
  CONSTRAINT `ck_notifications_link` CHECK (`ntf_link` IS NULL OR (`ntf_link` LIKE '/%' AND `ntf_link` NOT LIKE '//%'))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_notifications`
  ADD CONSTRAINT `tbl_notifications_use_id` FOREIGN KEY (`use_id`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_notifications_create_by` FOREIGN KEY (`ntf_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_notifications_update_by` FOREIGN KEY (`ntf_update_by`) REFERENCES `tbl_users` (`use_id`);
