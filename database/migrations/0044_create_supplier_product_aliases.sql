-- 0044_create_supplier_product_aliases.sql
-- Qué hace:   memoria por proveedor del lector de facturas (docs/specs/DESGLOSE_LECTURA_FOTO.md):
--             cómo llama el proveedor a cada producto en su factura (código o descripción) y la
--             equivalencia de unidades ("100 de la factura = 1 de mi producto"). Se aprende al guardar
--             una compra revisada; la última corrección reemplaza la anterior.
-- Depende de: 0024 (compras e inventario).
-- Asume:      la tabla no existe.

CREATE TABLE `tbl_supplier_product_aliases` (
  `spa_id` int NOT NULL AUTO_INCREMENT,
  `sup_id` int NOT NULL,
  `prd_id` int NOT NULL,
  `spa_key` varchar(160) NOT NULL COMMENT 'C:<código normalizado> o D:<descripción normalizada>',
  `spa_description` varchar(300) NOT NULL COMMENT 'Texto de la factura, para mostrarlo',
  `spa_invoice_units` int NOT NULL DEFAULT 1,
  `spa_product_units` int NOT NULL DEFAULT 1,
  `spa_create_by` int DEFAULT NULL,
  `spa_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `spa_update_by` int DEFAULT NULL,
  `spa_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`spa_id`),
  UNIQUE INDEX `uq_supplier_product_aliases_key` (`sup_id`, `spa_key`),
  INDEX `idx_supplier_product_aliases_product` (`prd_id`),
  CONSTRAINT `ck_supplier_product_aliases_units` CHECK (`spa_invoice_units` BETWEEN 1 AND 100000 AND `spa_product_units` BETWEEN 1 AND 100000)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_supplier_product_aliases`
  ADD CONSTRAINT `tbl_supplier_product_aliases_sup_id` FOREIGN KEY (`sup_id`) REFERENCES `tbl_suppliers` (`sup_id`),
  ADD CONSTRAINT `tbl_supplier_product_aliases_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_supplier_product_aliases_create_by` FOREIGN KEY (`spa_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_supplier_product_aliases_update_by` FOREIGN KEY (`spa_update_by`) REFERENCES `tbl_users` (`use_id`);
