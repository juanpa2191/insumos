-- 0009_create_pharmaceutical_forms.sql
-- Qué hace:   crea tbl_pharmaceutical_forms. Formas farmacéuticas de los medicamentos (solución inyectable, cápsula, tableta…).
--             Catálogo simple del patrón maestro (DEC-020): nombre único entre no eliminados,
--             estado, autoría (DEC-006) e idempotencia (DEC-016).
-- Depende de: bdtemplate.sql (tbl_status, tbl_users).
-- Asume:      la tabla no existe. Nace vacía: los registros los crea el usuario.

CREATE TABLE `tbl_pharmaceutical_forms` (
  `phf_id` int NOT NULL AUTO_INCREMENT,
  `phf_name` varchar(100) NOT NULL,
  `phf_description` varchar(255) DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `phf_name_active` varchar(100) GENERATED ALWAYS AS (IF(`sta_id` <> 3, `phf_name`, NULL)) VIRTUAL,
  `phf_create_by` int DEFAULT NULL,
  `phf_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `phf_update_by` int DEFAULT NULL,
  `phf_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `phf_delete_by` int DEFAULT NULL,
  `phf_delete_at` timestamp NULL DEFAULT NULL,
  `phf_idempotency_key` char(36) DEFAULT NULL,
  `phf_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`phf_id`),
  UNIQUE INDEX `uq_pharmaceutical_forms_name_active` (`phf_name_active`),
  UNIQUE INDEX `uq_pharmaceutical_forms_idempotency_key` (`phf_idempotency_key`),
  INDEX `idx_pharmaceutical_forms_status_name` (`sta_id`, `phf_name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_pharmaceutical_forms`
  ADD CONSTRAINT `tbl_pharmaceutical_forms_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_pharmaceutical_forms_create_by` FOREIGN KEY (`phf_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_pharmaceutical_forms_update_by` FOREIGN KEY (`phf_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_pharmaceutical_forms_delete_by` FOREIGN KEY (`phf_delete_by`) REFERENCES `tbl_users` (`use_id`);
