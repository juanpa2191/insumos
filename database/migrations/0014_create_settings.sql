-- 0014_create_settings.sql
-- Qué hace:   crea tbl_settings, los parámetros generales del sistema, y siembra el primero:
--             EXPIRY_WARNING_MONTHS (meses de aviso antes del vencimiento de un lote), en 6.
--             Las claves las crea una migración y viven en el código (SETTING_DEFINITIONS en
--             settings.service.js, que valida el tipo y el rango de cada una); desde la pantalla solo
--             se edita el valor. Cada cambio va a la bitácora con el valor anterior y el nuevo.
--             Solo columnas de actualización: una clave no se crea ni se elimina desde la aplicación.
-- Depende de: bdtemplate.sql (tbl_users).
-- Asume:      la tabla no existe. server/prisma/seed.js crea las claves que falten sin pisar valores.

CREATE TABLE `tbl_settings` (
  `set_id` int NOT NULL,
  `set_key` varchar(60) NOT NULL,
  `set_name` varchar(100) NOT NULL,
  `set_value` varchar(255) NOT NULL,
  `set_update_by` int DEFAULT NULL,
  `set_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`set_id`),
  UNIQUE INDEX `uq_settings_key` (`set_key`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_settings`
  ADD CONSTRAINT `tbl_settings_update_by` FOREIGN KEY (`set_update_by`) REFERENCES `tbl_users` (`use_id`);

INSERT INTO `tbl_settings` (`set_id`, `set_key`, `set_name`, `set_value`) VALUES
  (1, 'EXPIRY_WARNING_MONTHS', 'Meses de aviso antes del vencimiento', '6');
