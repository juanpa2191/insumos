-- 0010_create_administration_routes.sql
-- Qué hace:   crea tbl_administration_routes. Vías de administración de los medicamentos (I.V, I.M, S.C, oral…).
--             Catálogo simple del patrón maestro (DEC-020): nombre único entre no eliminados,
--             estado, autoría (DEC-006) e idempotencia (DEC-016).
-- Depende de: bdtemplate.sql (tbl_status, tbl_users).
-- Asume:      la tabla no existe. Nace vacía: los registros los crea el usuario.

CREATE TABLE `tbl_administration_routes` (
  `adr_id` int NOT NULL AUTO_INCREMENT,
  `adr_name` varchar(100) NOT NULL,
  `adr_description` varchar(255) DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `adr_name_active` varchar(100) GENERATED ALWAYS AS (IF(`sta_id` <> 3, `adr_name`, NULL)) VIRTUAL,
  `adr_create_by` int DEFAULT NULL,
  `adr_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `adr_update_by` int DEFAULT NULL,
  `adr_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `adr_delete_by` int DEFAULT NULL,
  `adr_delete_at` timestamp NULL DEFAULT NULL,
  `adr_idempotency_key` char(36) DEFAULT NULL,
  `adr_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`adr_id`),
  UNIQUE INDEX `uq_administration_routes_name_active` (`adr_name_active`),
  UNIQUE INDEX `uq_administration_routes_idempotency_key` (`adr_idempotency_key`),
  INDEX `idx_administration_routes_status_name` (`sta_id`, `adr_name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_administration_routes`
  ADD CONSTRAINT `tbl_administration_routes_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_administration_routes_create_by` FOREIGN KEY (`adr_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_administration_routes_update_by` FOREIGN KEY (`adr_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_administration_routes_delete_by` FOREIGN KEY (`adr_delete_by`) REFERENCES `tbl_users` (`use_id`);
