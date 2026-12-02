-- 0028_create_sale_price_margin.sql
-- Qué hace:   precio de venta y porcentaje de ganancia desde la compra y la venta
--             (docs/specs/SPEC_PRECIO_GANANCIA.md):
--             - tbl_products.prd_profit_percent:        porcentaje de ganancia de referencia
--                                                        (sobre el costo, sin IVA).
--             - tbl_purchase_lines.pul_new_sale_price y pul_new_profit_percent: precio y porcentaje
--                                                        que pasan al producto al confirmar
--                                                        (NULL = el producto no cambia).
--             - tbl_sale_lines.sll_update_product_price y sll_profit_percent: casilla "Actualizar
--                                                        el precio del producto" y porcentaje de la
--                                                        línea; pasan al producto al despachar.
-- Depende de: 0024 (compras), 0026 (ventas).
-- Asume:      las columnas no existen.

ALTER TABLE `tbl_products`
  ADD COLUMN `prd_profit_percent` decimal(5,2) DEFAULT NULL AFTER `prd_sale_price`,
  ADD CONSTRAINT `ck_products_profit_percent` CHECK (`prd_profit_percent` IS NULL OR `prd_profit_percent` BETWEEN -99.99 AND 999.99);

ALTER TABLE `tbl_purchase_lines`
  ADD COLUMN `pul_new_sale_price` decimal(18,2) DEFAULT NULL AFTER `pul_total`,
  ADD COLUMN `pul_new_profit_percent` decimal(5,2) DEFAULT NULL AFTER `pul_new_sale_price`,
  ADD CONSTRAINT `ck_purchase_lines_new_price` CHECK (
    (`pul_new_sale_price` IS NULL OR `pul_new_sale_price` >= 0)
    AND (`pul_new_profit_percent` IS NULL OR (`pul_new_sale_price` IS NOT NULL AND `pul_new_profit_percent` BETWEEN -99.99 AND 999.99))
  );

ALTER TABLE `tbl_sale_lines`
  ADD COLUMN `sll_update_product_price` tinyint(1) NOT NULL DEFAULT 0 AFTER `sll_unit_cost`,
  ADD COLUMN `sll_profit_percent` decimal(5,2) DEFAULT NULL AFTER `sll_update_product_price`,
  ADD CONSTRAINT `ck_sale_lines_profit_percent` CHECK (
    `sll_update_product_price` IN (0, 1)
    AND (`sll_profit_percent` IS NULL OR `sll_profit_percent` BETWEEN -99.99 AND 999.99)
  );
