-- 0006_create_brands.sql
-- Qué hace:   crea tbl_brands. Marcas o nombres comerciales de los productos.
--             Catálogo simple del patrón maestro (DEC-020): nombre único entre no eliminados,
--             estado, autoría (DEC-006) e idempotencia (DEC-016).
-- Depende de: bdtemplate.sql (tbl_status, tbl_users).
-- Asume:      la tabla no existe. Nace vacía: los registros los crea el usuario.

CREATE TABLE `tbl_brands` (
  `bra_id` int NOT NULL AUTO_INCREMENT,
  `bra_name` varchar(100) NOT NULL,
  `bra_description` varchar(255) DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `bra_name_active` varchar(100) GENERATED ALWAYS AS (IF(`sta_id` <> 3, `bra_name`, NULL)) VIRTUAL,
  `bra_create_by` int DEFAULT NULL,
  `bra_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `bra_update_by` int DEFAULT NULL,
  `bra_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `bra_delete_by` int DEFAULT NULL,
  `bra_delete_at` timestamp NULL DEFAULT NULL,
  `bra_idempotency_key` char(36) DEFAULT NULL,
  `bra_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`bra_id`),
  UNIQUE INDEX `uq_brands_name_active` (`bra_name_active`),
  UNIQUE INDEX `uq_brands_idempotency_key` (`bra_idempotency_key`),
  INDEX `idx_brands_status_name` (`sta_id`, `bra_name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_brands`
  ADD CONSTRAINT `tbl_brands_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_brands_create_by` FOREIGN KEY (`bra_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_brands_update_by` FOREIGN KEY (`bra_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_brands_delete_by` FOREIGN KEY (`bra_delete_by`) REFERENCES `tbl_users` (`use_id`);
