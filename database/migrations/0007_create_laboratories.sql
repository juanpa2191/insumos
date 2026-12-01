-- 0007_create_laboratories.sql
-- Qué hace:   crea tbl_laboratories. Laboratorios o fabricantes de los productos.
--             Catálogo simple del patrón maestro (DEC-020): nombre único entre no eliminados,
--             estado, autoría (DEC-006) e idempotencia (DEC-016).
-- Depende de: bdtemplate.sql (tbl_status, tbl_users).
-- Asume:      la tabla no existe. Nace vacía: los registros los crea el usuario.

CREATE TABLE `tbl_laboratories` (
  `lab_id` int NOT NULL AUTO_INCREMENT,
  `lab_name` varchar(100) NOT NULL,
  `lab_description` varchar(255) DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `lab_name_active` varchar(100) GENERATED ALWAYS AS (IF(`sta_id` <> 3, `lab_name`, NULL)) VIRTUAL,
  `lab_create_by` int DEFAULT NULL,
  `lab_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `lab_update_by` int DEFAULT NULL,
  `lab_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `lab_delete_by` int DEFAULT NULL,
  `lab_delete_at` timestamp NULL DEFAULT NULL,
  `lab_idempotency_key` char(36) DEFAULT NULL,
  `lab_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`lab_id`),
  UNIQUE INDEX `uq_laboratories_name_active` (`lab_name_active`),
  UNIQUE INDEX `uq_laboratories_idempotency_key` (`lab_idempotency_key`),
  INDEX `idx_laboratories_status_name` (`sta_id`, `lab_name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_laboratories`
  ADD CONSTRAINT `tbl_laboratories_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_laboratories_create_by` FOREIGN KEY (`lab_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_laboratories_update_by` FOREIGN KEY (`lab_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_laboratories_delete_by` FOREIGN KEY (`lab_delete_by`) REFERENCES `tbl_users` (`use_id`);
