-- 0023_create_product_barcodes.sql
-- Qué hace:   crea tbl_product_barcodes, los códigos de barras de cada producto
--             (docs/specs/SPEC_COMPRAS.md, "Códigos de barras del producto"). Un producto puede tener
--             varios (distintos fabricantes); un código es de un solo producto (UNIQUE). El service
--             guarda los GTIN (EAN-13, EAN-8, UPC-A, GTIN-14) normalizados a 14 dígitos con el dígito
--             de control verificado, y cualquier otro código en mayúsculas. Se guardan con el
--             producto; al eliminarlo (lógico) se borran para liberarlos, y la bitácora del producto
--             guarda cuáles tenía.
-- Depende de: 0011 (tbl_products).
-- Asume:      la tabla no existe. Nace vacía.

CREATE TABLE `tbl_product_barcodes` (
  `pbc_id` int NOT NULL AUTO_INCREMENT,
  `prd_id` int NOT NULL,
  `pbc_code` varchar(60) NOT NULL,
  `pbc_create_by` int DEFAULT NULL,
  `pbc_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`pbc_id`),
  UNIQUE INDEX `uq_product_barcodes_code` (`pbc_code`),
  INDEX `idx_product_barcodes_product` (`prd_id`),
  CONSTRAINT `ck_product_barcodes_code` CHECK (CHAR_LENGTH(`pbc_code`) >= 4)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_product_barcodes`
  ADD CONSTRAINT `tbl_product_barcodes_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_product_barcodes_create_by` FOREIGN KEY (`pbc_create_by`) REFERENCES `tbl_users` (`use_id`);
