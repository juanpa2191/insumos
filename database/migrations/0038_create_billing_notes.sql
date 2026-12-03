-- 0038_create_billing_notes.sql
-- Qué hace:   notas crédito y débito, cobro etapa 2 (docs/specs/SPEC_COBRO.md y DESGLOSE_COBRO_ETAPA2.md):
--             - tbl_billing_document_lines.bdl_restock: en una línea de devolución, si lo devuelto vuelve
--                                             a existencias (1) o no (0, dañado o vencido; decisión U1).
--             - tbl_billing_line_serials:     seriales devueltos en una línea de nota crédito (N4).
--             - tbl_inventory_movements:      bdo_id / bdl_id y los tipos RETURN (+, al emitir la nota con
--                                             devolución) y RETURN_CANCEL (−, al anularla).
--             - motivos de la nota crédito (13-17), de la nota débito (18-20) y de su anulación (21-23).
--             - la página 601 y los permisos 600-602 pasan a "documentos de cobro"; permiso 604 (preparar notas) al Administrador.
--             - parámetros 18-19: primer número de nota crédito y de nota débito (decisión U3).
-- Depende de: 0024 (inventario), 0026 (ventas), 0031 y 0032 (cobro).
-- Asume:      trr_id 13-23, per_id 604 y set_id 18-19 libres. Coinciden con
--             server/src/common/constants/transitionReasons.constants.js, permissions.constants.js,
--             settings.constants.js y server/prisma/seed.js.

ALTER TABLE `tbl_billing_document_lines`
  ADD COLUMN `bdl_restock` tinyint(1) DEFAULT NULL AFTER `bdl_concept`,
  ADD CONSTRAINT `ck_billing_document_lines_restock` CHECK (`bdl_restock` IS NULL OR (`bdl_restock` IN (0, 1) AND `sll_id` IS NOT NULL));

CREATE TABLE `tbl_billing_line_serials` (
  `bls_id` int NOT NULL AUTO_INCREMENT,
  `bdl_id` int NOT NULL,
  `ser_id` int NOT NULL,
  PRIMARY KEY (`bls_id`),
  UNIQUE INDEX `uq_billing_line_serials_serial` (`bdl_id`, `ser_id`),
  INDEX `idx_billing_line_serials_serial` (`ser_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_billing_line_serials`
  ADD CONSTRAINT `tbl_billing_line_serials_bdl_id` FOREIGN KEY (`bdl_id`) REFERENCES `tbl_billing_document_lines` (`bdl_id`),
  ADD CONSTRAINT `tbl_billing_line_serials_ser_id` FOREIGN KEY (`ser_id`) REFERENCES `tbl_inventory_serials` (`ser_id`);

-- Kardex: devoluciones de la nota crédito y su anulación.
ALTER TABLE `tbl_inventory_movements`
  DROP CHECK `ck_inventory_movements_type`,
  DROP CHECK `ck_inventory_movements_quantity`;

ALTER TABLE `tbl_inventory_movements`
  ADD COLUMN `bdo_id` int DEFAULT NULL AFTER `sll_id`,
  ADD COLUMN `bdl_id` int DEFAULT NULL AFTER `bdo_id`,
  ADD INDEX `idx_inventory_movements_billing_document` (`bdo_id`),
  ADD CONSTRAINT `ck_inventory_movements_type` CHECK (`mov_type` IN ('PURCHASE', 'PURCHASE_CANCEL', 'SALE', 'SALE_CANCEL', 'RETURN', 'RETURN_CANCEL')),
  ADD CONSTRAINT `ck_inventory_movements_quantity` CHECK (
    (`mov_type` IN ('PURCHASE', 'SALE_CANCEL', 'RETURN') AND `mov_quantity` > 0)
    OR (`mov_type` IN ('PURCHASE_CANCEL', 'SALE', 'RETURN_CANCEL') AND `mov_quantity` < 0)
  ),
  ADD CONSTRAINT `tbl_inventory_movements_bdo_id` FOREIGN KEY (`bdo_id`) REFERENCES `tbl_billing_documents` (`bdo_id`),
  ADD CONSTRAINT `tbl_inventory_movements_bdl_id` FOREIGN KEY (`bdl_id`) REFERENCES `tbl_billing_document_lines` (`bdl_id`);

INSERT INTO `tbl_transition_reasons` (`trr_id`, `trr_scope`, `trr_key`, `trr_name`, `trr_requires_observation`, `trr_order`) VALUES
  (13, 'CREDIT_NOTE', 'FACTORY_DEFECT', 'Producto con defecto de fábrica', 0, 1),
  (14, 'CREDIT_NOTE', 'DISPATCH_ERROR', 'Error en el despacho', 0, 2),
  (15, 'CREDIT_NOTE', 'DISCOUNT', 'Descuento comercial', 0, 3),
  (16, 'CREDIT_NOTE', 'PRICE_ERROR', 'Error en el precio', 0, 4),
  (17, 'CREDIT_NOTE', 'OTHER', 'Otro (explicar)', 1, 5),
  (18, 'DEBIT_NOTE', 'MISSING_CHARGE', 'Cobro no incluido (flete, domicilio)', 0, 1),
  (19, 'DEBIT_NOTE', 'PRICE_ERROR', 'Error en el precio', 0, 2),
  (20, 'DEBIT_NOTE', 'OTHER', 'Otro (explicar)', 1, 3),
  (21, 'BILLING_NOTE_CANCEL', 'DATA_ERROR', 'Error en los datos', 0, 1),
  (22, 'BILLING_NOTE_CANCEL', 'DUPLICATED', 'Nota registrada dos veces', 0, 2),
  (23, 'BILLING_NOTE_CANCEL', 'OTHER', 'Otro (explicar)', 1, 3);

UPDATE `tbl_pages` SET `pag_name` = 'Documentos de cobro' WHERE `pag_id` = 601;
UPDATE `tbl_permissions` SET `per_name` = 'Ver documentos de cobro' WHERE `per_id` = 600;
UPDATE `tbl_permissions` SET `per_name` = 'Emitir documentos de cobro' WHERE `per_id` = 601;
UPDATE `tbl_permissions` SET `per_name` = 'Anular documentos de cobro' WHERE `per_id` = 602;

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (604, 601, 'billing.documents.saveNote', 'Preparar notas crédito y débito');

-- Administrador: el permiso nuevo (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`) VALUES (1, 604);

INSERT INTO `tbl_settings` (`set_id`, `set_key`, `set_name`, `set_value`) VALUES
  (18, 'CREDIT_NOTE_FIRST_NUMBER', 'Primer número de nota crédito', '1'),
  (19, 'DEBIT_NOTE_FIRST_NUMBER', 'Primer número de nota débito', '1');
