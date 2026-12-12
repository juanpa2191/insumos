-- 0043_add_purchase_discounts.sql
-- Qué hace:   descuentos de la compra y fecha de pago (docs/specs/DESGLOSE_DESCUENTO_FECHA_PAGO.md):
--             - tbl_purchases.pur_discount_percent, pur_discount: descuento de toda la compra (manual);
--                                                   no baja la base del IVA.
--             - tbl_purchases.pur_invoice_date: solo el comentario; en pantalla es la fecha de pago.
--             - tbl_purchase_lines.pul_discount_percent, pul_discount: descuento del producto, que baja la
--                                                   base del IVA (pul_subtotal ya lo descuenta).
--             - tbl_purchase_lines.pul_purchase_discount: la parte de la línea en el descuento de la compra.
--             - tbl_purchase_lines.pul_net_unit_cost: costo unitario con los dos descuentos, sin IVA; es el
--                                                   que entra al kardex. Las líneas existentes toman pul_unit_cost.
--             - tbl_supplier_products.spr_last_discount_percent: último % de descuento con el proveedor.
--             Las compras existentes quedan con 0 % y sus importes no cambian.
-- Depende de: 0024 (compras e inventario).
-- Asume:      las columnas no existen.

ALTER TABLE `tbl_purchases`
  ADD COLUMN `pur_discount_percent` decimal(5,2) NOT NULL DEFAULT 0 AFTER `pur_subtotal`,
  ADD COLUMN `pur_discount` decimal(18,2) NOT NULL DEFAULT 0 AFTER `pur_discount_percent`,
  MODIFY COLUMN `pur_invoice_date` date NOT NULL COMMENT 'Fecha de pago (en pantalla). Conserva el nombre de la columna',
  ADD CONSTRAINT `ck_purchases_discount` CHECK (`pur_discount_percent` >= 0 AND `pur_discount_percent` < 100 AND `pur_discount` >= 0);

ALTER TABLE `tbl_purchase_lines`
  ADD COLUMN `pul_discount_percent` decimal(5,2) NOT NULL DEFAULT 0 AFTER `pul_unit_cost`,
  ADD COLUMN `pul_discount` decimal(18,2) NOT NULL DEFAULT 0 AFTER `pul_discount_percent`,
  ADD COLUMN `pul_purchase_discount` decimal(18,2) NOT NULL DEFAULT 0 AFTER `pul_subtotal`,
  ADD COLUMN `pul_net_unit_cost` decimal(18,2) DEFAULT NULL AFTER `pul_total`;

UPDATE `tbl_purchase_lines` SET `pul_net_unit_cost` = `pul_unit_cost`;

ALTER TABLE `tbl_purchase_lines`
  MODIFY COLUMN `pul_net_unit_cost` decimal(18,2) NOT NULL,
  DROP CHECK `ck_purchase_lines_values`,
  ADD CONSTRAINT `ck_purchase_lines_values` CHECK (
    `pul_order` >= 1 AND `pul_quantity` >= 1 AND `pul_unit_cost` >= 0
    AND `pul_vat_rate` >= 0 AND `pul_vat_rate` <= 100
    AND `pul_discount_percent` >= 0 AND `pul_discount_percent` < 100 AND `pul_discount` >= 0
    AND `pul_subtotal` = `pul_quantity` * `pul_unit_cost` - `pul_discount`
    AND `pul_subtotal` >= 0 AND `pul_vat` >= 0
    AND `pul_purchase_discount` >= 0 AND `pul_purchase_discount` <= `pul_subtotal`
    AND `pul_net_unit_cost` >= 0
    AND `pul_total` = `pul_subtotal` - `pul_purchase_discount` + `pul_vat`
  );

ALTER TABLE `tbl_supplier_products`
  ADD COLUMN `spr_last_discount_percent` decimal(5,2) NOT NULL DEFAULT 0 AFTER `spr_last_unit_cost`;
