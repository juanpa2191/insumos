-- 0041_add_lot_identity.sql
-- Qué hace:   marca, laboratorio y registro sanitario por lote (docs/specs/DESGLOSE_LOTE_MARCA_REGISTRO.md):
--             - tbl_purchase_lines.bra_id, lab_id, pul_sanitary_registration: lo que trae la línea de compra
--                                                   (NULL si el producto no maneja lote).
--             - tbl_inventory_lots.bra_id, lab_id, lot_sanitary_registration: lo que guarda el lote al crearse;
--                                                   un lote con número no cambia de marca, laboratorio ni registro.
--             Los lotes y las líneas que ya existen toman los datos actuales de su producto (en compras
--             confirmadas es una aproximación: antes no se guardaba el dato).
-- Depende de: 0006 (marcas), 0007 (laboratorios), 0024 (compras e inventario).
-- Asume:      las columnas no existen.

ALTER TABLE `tbl_purchase_lines`
  ADD COLUMN `bra_id` int DEFAULT NULL AFTER `pul_expiry_date`,
  ADD COLUMN `lab_id` int DEFAULT NULL AFTER `bra_id`,
  ADD COLUMN `pul_sanitary_registration` varchar(100) DEFAULT NULL AFTER `lab_id`,
  ADD CONSTRAINT `tbl_purchase_lines_bra_id` FOREIGN KEY (`bra_id`) REFERENCES `tbl_brands` (`bra_id`),
  ADD CONSTRAINT `tbl_purchase_lines_lab_id` FOREIGN KEY (`lab_id`) REFERENCES `tbl_laboratories` (`lab_id`);

ALTER TABLE `tbl_inventory_lots`
  ADD COLUMN `bra_id` int DEFAULT NULL AFTER `lot_expiry_date`,
  ADD COLUMN `lab_id` int DEFAULT NULL AFTER `bra_id`,
  ADD COLUMN `lot_sanitary_registration` varchar(100) DEFAULT NULL AFTER `lab_id`,
  ADD CONSTRAINT `tbl_inventory_lots_bra_id` FOREIGN KEY (`bra_id`) REFERENCES `tbl_brands` (`bra_id`),
  ADD CONSTRAINT `tbl_inventory_lots_lab_id` FOREIGN KEY (`lab_id`) REFERENCES `tbl_laboratories` (`lab_id`);

UPDATE `tbl_inventory_lots` l
  JOIN `tbl_products` p ON p.`prd_id` = l.`prd_id`
  SET l.`bra_id` = p.`bra_id`, l.`lab_id` = p.`lab_id`, l.`lot_sanitary_registration` = p.`prd_sanitary_registration`;

UPDATE `tbl_purchase_lines` pl
  JOIN `tbl_products` p ON p.`prd_id` = pl.`prd_id`
  SET pl.`bra_id` = p.`bra_id`, pl.`lab_id` = p.`lab_id`, pl.`pul_sanitary_registration` = p.`prd_sanitary_registration`
  WHERE p.`prd_tracks_lot` = 1;
