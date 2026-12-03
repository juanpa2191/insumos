-- 0035_create_password_resets.sql
-- Qué hace:   crea la tabla de códigos de recuperación de contraseña (DEC-004; docs/specs/SPEC_NOTIFICACIONES.md,
--             etapa C, y DESGLOSE_CORREO_ETAPA_C.md, ficha C1):
--             - un código vigente por usuario (UNIQUE use_id; pedir otro lo reemplaza con upsert);
--             - solo el HMAC-SHA256 del código, nunca el código;
--             - hasta 5 intentos, descontados antes de comparar.
--             Registro transitorio (DATABASE_STANDARD, "Tablas exentas"): se borra físicamente al usarse o
--             al vencer (job passwordResetCleanup); cuatro columnas de autoría, con *_by en NULL (sin sesión).
-- Depende de: tbl_users (bdtemplate.sql).
-- Asume:      la tabla no existe; el prefijo pwr está libre.

CREATE TABLE `tbl_password_resets` (
  `pwr_id` int NOT NULL AUTO_INCREMENT,
  `use_id` int NOT NULL,
  `pwr_code_hash` char(64) NOT NULL,
  `pwr_expires_at` datetime NOT NULL,
  `pwr_attempts` tinyint NOT NULL DEFAULT 0,
  `pwr_create_by` int DEFAULT NULL,
  `pwr_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `pwr_update_by` int DEFAULT NULL,
  `pwr_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`pwr_id`),
  UNIQUE INDEX `uq_password_resets_user` (`use_id`),
  INDEX `idx_password_resets_expires` (`pwr_expires_at`),
  CONSTRAINT `ck_password_resets_attempts` CHECK (`pwr_attempts` BETWEEN 0 AND 5)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_password_resets`
  ADD CONSTRAINT `tbl_password_resets_use_id` FOREIGN KEY (`use_id`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_password_resets_create_by` FOREIGN KEY (`pwr_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_password_resets_update_by` FOREIGN KEY (`pwr_update_by`) REFERENCES `tbl_users` (`use_id`);
