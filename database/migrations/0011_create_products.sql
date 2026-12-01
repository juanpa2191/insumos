-- 0011_create_products.sql
-- Qué hace:   crea tbl_products, el catálogo de todo lo que se compra y se vende
--             (docs/specs/SPEC_CATALOGO_PRODUCTOS.md). Código único entre no eliminados, precio por
--             unidad de venta (DEC-024), IVA opcional con tarifa editable, indicadores de lote,
--             vencimiento, estéril y cadena de frío. Las reglas que dependen del tipo (datos de
--             medicamento, servicio sin lote) las aplica el service: la BD guarda las que no
--             necesitan leer otra tabla.
-- Depende de: 0004 (tipos), 0005 (categorías), 0006 (marcas), 0007 (laboratorios),
--             0008 (presentaciones), 0009 (formas farmacéuticas).
-- Asume:      la tabla no existe. Nace vacía: la carga del portafolio es un paso aparte.

CREATE TABLE `tbl_products` (
  `prd_id` int NOT NULL AUTO_INCREMENT,
  `prd_code` varchar(30) NOT NULL,
  `prd_name` varchar(200) NOT NULL,
  `prd_description` varchar(1000) DEFAULT NULL,
  `pty_id` int NOT NULL,
  `cat_id` int NOT NULL,
  `bra_id` int DEFAULT NULL,
  `lab_id` int DEFAULT NULL,
  `prd_reference` varchar(100) DEFAULT NULL,
  `prd_sanitary_registration` varchar(100) DEFAULT NULL,
  `prd_usage` varchar(10) NOT NULL,
  `prd_sale_unit_prs_id` int NOT NULL,
  `prd_content_quantity` int DEFAULT NULL,
  `prd_content_prs_id` int DEFAULT NULL,
  `prd_sale_price` decimal(18,2) NOT NULL,
  `prd_has_vat` tinyint(1) NOT NULL DEFAULT 0,
  `prd_vat_rate` decimal(5,2) DEFAULT NULL,
  `prd_tracks_lot` tinyint(1) NOT NULL DEFAULT 1,
  `prd_tracks_expiry` tinyint(1) NOT NULL DEFAULT 1,
  `prd_is_sterile` tinyint(1) NOT NULL DEFAULT 0,
  `prd_cold_chain` tinyint(1) NOT NULL DEFAULT 0,
  `phf_id` int DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `prd_code_active` varchar(30) GENERATED ALWAYS AS (IF(`sta_id` <> 3, `prd_code`, NULL)) VIRTUAL,
  `prd_create_by` int DEFAULT NULL,
  `prd_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `prd_update_by` int DEFAULT NULL,
  `prd_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `prd_delete_by` int DEFAULT NULL,
  `prd_delete_at` timestamp NULL DEFAULT NULL,
  `prd_idempotency_key` char(36) DEFAULT NULL,
  `prd_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`prd_id`),
  UNIQUE INDEX `uq_products_code_active` (`prd_code_active`),
  UNIQUE INDEX `uq_products_idempotency_key` (`prd_idempotency_key`),
  INDEX `idx_products_status_name` (`sta_id`, `prd_name`),
  INDEX `idx_products_type` (`pty_id`, `sta_id`),
  INDEX `idx_products_category` (`cat_id`, `sta_id`),
  CONSTRAINT `ck_products_usage` CHECK (`prd_usage` IN ('HUMAN', 'VETERINARY')),
  CONSTRAINT `ck_products_flags` CHECK (
    `prd_has_vat` IN (0, 1) AND `prd_tracks_lot` IN (0, 1) AND `prd_tracks_expiry` IN (0, 1)
    AND `prd_is_sterile` IN (0, 1) AND `prd_cold_chain` IN (0, 1)
  ),
  CONSTRAINT `ck_products_price` CHECK (`prd_sale_price` >= 0),
  CONSTRAINT `ck_products_vat` CHECK (
    (`prd_has_vat` = 1 AND `prd_vat_rate` > 0 AND `prd_vat_rate` <= 100)
    OR (`prd_has_vat` = 0 AND `prd_vat_rate` IS NULL)
  ),
  CONSTRAINT `ck_products_expiry_needs_lot` CHECK (`prd_tracks_expiry` = 0 OR `prd_tracks_lot` = 1),
  CONSTRAINT `ck_products_content` CHECK (
    (`prd_content_quantity` IS NULL AND `prd_content_prs_id` IS NULL)
    OR (`prd_content_quantity` >= 1 AND `prd_content_prs_id` IS NOT NULL)
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_products`
  ADD CONSTRAINT `tbl_products_pty_id` FOREIGN KEY (`pty_id`) REFERENCES `tbl_product_types` (`pty_id`),
  ADD CONSTRAINT `tbl_products_cat_id` FOREIGN KEY (`cat_id`) REFERENCES `tbl_categories` (`cat_id`),
  ADD CONSTRAINT `tbl_products_bra_id` FOREIGN KEY (`bra_id`) REFERENCES `tbl_brands` (`bra_id`),
  ADD CONSTRAINT `tbl_products_lab_id` FOREIGN KEY (`lab_id`) REFERENCES `tbl_laboratories` (`lab_id`),
  ADD CONSTRAINT `tbl_products_sale_unit_prs_id` FOREIGN KEY (`prd_sale_unit_prs_id`) REFERENCES `tbl_presentations` (`prs_id`),
  ADD CONSTRAINT `tbl_products_content_prs_id` FOREIGN KEY (`prd_content_prs_id`) REFERENCES `tbl_presentations` (`prs_id`),
  ADD CONSTRAINT `tbl_products_phf_id` FOREIGN KEY (`phf_id`) REFERENCES `tbl_pharmaceutical_forms` (`phf_id`),
  ADD CONSTRAINT `tbl_products_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_products_create_by` FOREIGN KEY (`prd_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_products_update_by` FOREIGN KEY (`prd_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_products_delete_by` FOREIGN KEY (`prd_delete_by`) REFERENCES `tbl_users` (`use_id`);
