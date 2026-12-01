-- 0008_create_presentations.sql
-- Qué hace:   crea tbl_presentations. Presentaciones: unidades de venta y de contenido (caja, frasco, ampolla, vial, par, unidad…).
--             Catálogo simple del patrón maestro (DEC-020): nombre único entre no eliminados,
--             estado, autoría (DEC-006) e idempotencia (DEC-016).
-- Depende de: bdtemplate.sql (tbl_status, tbl_users).
-- Asume:      la tabla no existe. Nace vacía: los registros los crea el usuario.

CREATE TABLE `tbl_presentations` (
  `prs_id` int NOT NULL AUTO_INCREMENT,
  `prs_name` varchar(100) NOT NULL,
  `prs_description` varchar(255) DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `prs_name_active` varchar(100) GENERATED ALWAYS AS (IF(`sta_id` <> 3, `prs_name`, NULL)) VIRTUAL,
  `prs_create_by` int DEFAULT NULL,
  `prs_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `prs_update_by` int DEFAULT NULL,
  `prs_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `prs_delete_by` int DEFAULT NULL,
  `prs_delete_at` timestamp NULL DEFAULT NULL,
  `prs_idempotency_key` char(36) DEFAULT NULL,
  `prs_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`prs_id`),
  UNIQUE INDEX `uq_presentations_name_active` (`prs_name_active`),
  UNIQUE INDEX `uq_presentations_idempotency_key` (`prs_idempotency_key`),
  INDEX `idx_presentations_status_name` (`sta_id`, `prs_name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_presentations`
  ADD CONSTRAINT `tbl_presentations_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_presentations_create_by` FOREIGN KEY (`prs_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_presentations_update_by` FOREIGN KEY (`prs_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_presentations_delete_by` FOREIGN KEY (`prs_delete_by`) REFERENCES `tbl_users` (`use_id`);
