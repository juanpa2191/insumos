-- 0005_create_categories.sql
-- Qué hace:   crea tbl_categories. Categorías (líneas de producto): hospitalario, laboratorio, suturas, administración de líquidos…
--             Catálogo simple del patrón maestro (DEC-020): nombre único entre no eliminados,
--             estado, autoría (DEC-006) e idempotencia (DEC-016).
-- Depende de: bdtemplate.sql (tbl_status, tbl_users).
-- Asume:      la tabla no existe. Nace vacía: los registros los crea el usuario.

CREATE TABLE `tbl_categories` (
  `cat_id` int NOT NULL AUTO_INCREMENT,
  `cat_name` varchar(100) NOT NULL,
  `cat_description` varchar(255) DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `cat_name_active` varchar(100) GENERATED ALWAYS AS (IF(`sta_id` <> 3, `cat_name`, NULL)) VIRTUAL,
  `cat_create_by` int DEFAULT NULL,
  `cat_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `cat_update_by` int DEFAULT NULL,
  `cat_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `cat_delete_by` int DEFAULT NULL,
  `cat_delete_at` timestamp NULL DEFAULT NULL,
  `cat_idempotency_key` char(36) DEFAULT NULL,
  `cat_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`cat_id`),
  UNIQUE INDEX `uq_categories_name_active` (`cat_name_active`),
  UNIQUE INDEX `uq_categories_idempotency_key` (`cat_idempotency_key`),
  INDEX `idx_categories_status_name` (`sta_id`, `cat_name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_categories`
  ADD CONSTRAINT `tbl_categories_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_categories_create_by` FOREIGN KEY (`cat_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_categories_update_by` FOREIGN KEY (`cat_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_categories_delete_by` FOREIGN KEY (`cat_delete_by`) REFERENCES `tbl_users` (`use_id`);
