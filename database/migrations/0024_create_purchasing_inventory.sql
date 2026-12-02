-- 0024_create_purchasing_inventory.sql
-- Qué hace:   crea las tablas de compras y del inventario base (docs/specs/SPEC_COMPRAS.md):
--             - tbl_transition_reasons:       motivos de las transiciones manuales, por ámbito
--                                             (catálogo versionado con el código, sembrado aquí).
--             - tbl_purchases:                la factura del proveedor con lo recibido. Workflow
--                                             DRAFT → CONFIRMED → CANCELLED en pur_state; sta_id solo
--                                             marca el borrador eliminado. Una factura de un proveedor
--                                             se registra una vez entre compras vigentes (INV-I4).
--             - tbl_purchase_lines:           productos, cantidades, costos, IVA, lote y vencimiento.
--             - tbl_purchase_line_serials:    seriales opcionales de los equipos.
--             - tbl_purchase_status_history:  historial de estados con motivo e idempotencia.
--             - tbl_inventory_lots:           un lote por producto y número (INV-I2); el producto sin
--                                             lote tiene un único lote con número nulo.
--             - tbl_inventory_movements:      kardex con cantidad con signo. La existencia NO se
--                                             guarda: es la suma de los movimientos del lote.
--             - tbl_inventory_serials:        una unidad de un equipo; serial único por producto
--                                             entre no anulados (INV-I6).
--             - tbl_supplier_products:        último costo e IVA de cada producto con cada proveedor.
-- Depende de: 0011 (productos), 0021 (proveedores).
-- Asume:      las tablas no existen. Los ids de los motivos coinciden con
--             server/src/common/constants/transitionReasons.constants.js y server/prisma/seed.js.

CREATE TABLE `tbl_transition_reasons` (
  `trr_id` int NOT NULL,
  `trr_scope` varchar(30) NOT NULL,
  `trr_key` varchar(30) NOT NULL,
  `trr_name` varchar(100) NOT NULL,
  `trr_requires_observation` tinyint(1) NOT NULL DEFAULT 0,
  `trr_order` int NOT NULL,
  PRIMARY KEY (`trr_id`),
  UNIQUE INDEX `uq_transition_reasons_scope_key` (`trr_scope`, `trr_key`),
  CONSTRAINT `ck_transition_reasons_flags` CHECK (`trr_requires_observation` IN (0, 1) AND `trr_order` >= 1)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

INSERT INTO `tbl_transition_reasons` (`trr_id`, `trr_scope`, `trr_key`, `trr_name`, `trr_requires_observation`, `trr_order`) VALUES
  (1, 'PURCHASE_CANCEL', 'TYPING_ERROR', 'Error al registrar', 0, 1),
  (2, 'PURCHASE_CANCEL', 'DUPLICATED', 'Compra registrada dos veces', 0, 2),
  (3, 'PURCHASE_CANCEL', 'SUPPLIER_RETURN', 'Devolución total al proveedor', 0, 3),
  (4, 'PURCHASE_CANCEL', 'OTHER', 'Otro (explicar)', 1, 4);

CREATE TABLE `tbl_purchases` (
  `pur_id` int NOT NULL AUTO_INCREMENT,
  `sup_id` int NOT NULL,
  `pur_invoice_number` varchar(40) NOT NULL,
  `pur_invoice_date` date NOT NULL,
  `pur_state` varchar(12) NOT NULL DEFAULT 'DRAFT',
  `pur_subtotal` decimal(18,2) NOT NULL DEFAULT 0,
  `pur_vat` decimal(18,2) NOT NULL DEFAULT 0,
  `pur_total` decimal(18,2) NOT NULL DEFAULT 0,
  `pur_notes` varchar(500) DEFAULT NULL,
  `pur_confirmed_at` datetime DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `pur_invoice_active` varchar(52) GENERATED ALWAYS AS (
    IF(`sta_id` <> 3 AND `pur_state` <> 'CANCELLED', CONCAT(`sup_id`, '-', `pur_invoice_number`), NULL)
  ) VIRTUAL,
  `pur_create_by` int DEFAULT NULL,
  `pur_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `pur_update_by` int DEFAULT NULL,
  `pur_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `pur_delete_by` int DEFAULT NULL,
  `pur_delete_at` timestamp NULL DEFAULT NULL,
  `pur_idempotency_key` char(36) DEFAULT NULL,
  `pur_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`pur_id`),
  UNIQUE INDEX `uq_purchases_invoice_active` (`pur_invoice_active`),
  UNIQUE INDEX `uq_purchases_idempotency_key` (`pur_idempotency_key`),
  INDEX `idx_purchases_state_date` (`sta_id`, `pur_state`, `pur_invoice_date`),
  INDEX `idx_purchases_supplier` (`sup_id`, `pur_state`),
  CONSTRAINT `ck_purchases_state` CHECK (`pur_state` IN ('DRAFT', 'CONFIRMED', 'CANCELLED')),
  CONSTRAINT `ck_purchases_confirmed_at` CHECK ((`pur_state` = 'DRAFT') = (`pur_confirmed_at` IS NULL)),
  CONSTRAINT `ck_purchases_delete_draft` CHECK (`sta_id` <> 3 OR `pur_state` = 'DRAFT'),
  CONSTRAINT `ck_purchases_amounts` CHECK (`pur_subtotal` >= 0 AND `pur_vat` >= 0 AND `pur_total` >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_purchases`
  ADD CONSTRAINT `tbl_purchases_sup_id` FOREIGN KEY (`sup_id`) REFERENCES `tbl_suppliers` (`sup_id`),
  ADD CONSTRAINT `tbl_purchases_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_purchases_create_by` FOREIGN KEY (`pur_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_purchases_update_by` FOREIGN KEY (`pur_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_purchases_delete_by` FOREIGN KEY (`pur_delete_by`) REFERENCES `tbl_users` (`use_id`);

-- Líneas: se guardan enteras con la compra mientras es borrador; sin autoría propia.
CREATE TABLE `tbl_purchase_lines` (
  `pul_id` int NOT NULL AUTO_INCREMENT,
  `pur_id` int NOT NULL,
  `pul_order` int NOT NULL,
  `prd_id` int NOT NULL,
  `pul_quantity` int NOT NULL,
  `pul_unit_cost` decimal(18,2) NOT NULL,
  `pul_vat_rate` decimal(5,2) NOT NULL DEFAULT 0,
  `pul_subtotal` decimal(18,2) NOT NULL,
  `pul_vat` decimal(18,2) NOT NULL,
  `pul_total` decimal(18,2) NOT NULL,
  `pul_lot_number` varchar(40) DEFAULT NULL,
  `pul_expiry_date` date DEFAULT NULL,
  PRIMARY KEY (`pul_id`),
  UNIQUE INDEX `uq_purchase_lines_order` (`pur_id`, `pul_order`),
  INDEX `idx_purchase_lines_product` (`prd_id`),
  CONSTRAINT `ck_purchase_lines_values` CHECK (
    `pul_order` >= 1 AND `pul_quantity` >= 1 AND `pul_unit_cost` >= 0
    AND `pul_vat_rate` >= 0 AND `pul_vat_rate` <= 100
    AND `pul_subtotal` >= 0 AND `pul_vat` >= 0 AND `pul_total` = `pul_subtotal` + `pul_vat`
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_purchase_lines`
  ADD CONSTRAINT `tbl_purchase_lines_pur_id` FOREIGN KEY (`pur_id`) REFERENCES `tbl_purchases` (`pur_id`),
  ADD CONSTRAINT `tbl_purchase_lines_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`);

CREATE TABLE `tbl_purchase_line_serials` (
  `pls_id` int NOT NULL AUTO_INCREMENT,
  `pul_id` int NOT NULL,
  `pls_serial` varchar(60) NOT NULL,
  PRIMARY KEY (`pls_id`),
  UNIQUE INDEX `uq_purchase_line_serials_serial` (`pul_id`, `pls_serial`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_purchase_line_serials`
  ADD CONSTRAINT `tbl_purchase_line_serials_pul_id` FOREIGN KEY (`pul_id`) REFERENCES `tbl_purchase_lines` (`pul_id`);

CREATE TABLE `tbl_purchase_status_history` (
  `psh_id` int NOT NULL AUTO_INCREMENT,
  `pur_id` int NOT NULL,
  `psh_action` varchar(20) NOT NULL,
  `psh_from_state` varchar(12) NOT NULL,
  `psh_to_state` varchar(12) NOT NULL,
  `trr_id` int DEFAULT NULL,
  `psh_observation` varchar(500) DEFAULT NULL,
  `psh_create_by` int DEFAULT NULL,
  `psh_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `psh_idempotency_key` char(36) DEFAULT NULL,
  `psh_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`psh_id`),
  UNIQUE INDEX `uq_purchase_status_history_idempotency_key` (`psh_idempotency_key`),
  INDEX `idx_purchase_status_history_purchase` (`pur_id`, `psh_create_at`),
  CONSTRAINT `ck_purchase_status_history_states` CHECK (
    `psh_from_state` IN ('DRAFT', 'CONFIRMED', 'CANCELLED') AND `psh_to_state` IN ('DRAFT', 'CONFIRMED', 'CANCELLED')
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_purchase_status_history`
  ADD CONSTRAINT `tbl_purchase_status_history_pur_id` FOREIGN KEY (`pur_id`) REFERENCES `tbl_purchases` (`pur_id`),
  ADD CONSTRAINT `tbl_purchase_status_history_trr_id` FOREIGN KEY (`trr_id`) REFERENCES `tbl_transition_reasons` (`trr_id`),
  ADD CONSTRAINT `tbl_purchase_status_history_create_by` FOREIGN KEY (`psh_create_by`) REFERENCES `tbl_users` (`use_id`);

CREATE TABLE `tbl_inventory_lots` (
  `lot_id` int NOT NULL AUTO_INCREMENT,
  `prd_id` int NOT NULL,
  `lot_number` varchar(40) DEFAULT NULL,
  `lot_expiry_date` date DEFAULT NULL,
  `lot_number_key` varchar(40) GENERATED ALWAYS AS (IFNULL(`lot_number`, '')) STORED,
  `pur_id` int DEFAULT NULL,
  `lot_create_by` int DEFAULT NULL,
  `lot_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`lot_id`),
  UNIQUE INDEX `uq_inventory_lots_product_number` (`prd_id`, `lot_number_key`),
  INDEX `idx_inventory_lots_expiry` (`lot_expiry_date`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_inventory_lots`
  ADD CONSTRAINT `tbl_inventory_lots_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_inventory_lots_pur_id` FOREIGN KEY (`pur_id`) REFERENCES `tbl_purchases` (`pur_id`),
  ADD CONSTRAINT `tbl_inventory_lots_create_by` FOREIGN KEY (`lot_create_by`) REFERENCES `tbl_users` (`use_id`);

CREATE TABLE `tbl_inventory_movements` (
  `mov_id` int NOT NULL AUTO_INCREMENT,
  `lot_id` int NOT NULL,
  `mov_type` varchar(20) NOT NULL,
  `mov_quantity` int NOT NULL,
  `mov_unit_cost` decimal(18,2) DEFAULT NULL,
  `pur_id` int DEFAULT NULL,
  `pul_id` int DEFAULT NULL,
  `mov_create_by` int DEFAULT NULL,
  `mov_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`mov_id`),
  INDEX `idx_inventory_movements_lot` (`lot_id`, `mov_create_at`),
  INDEX `idx_inventory_movements_purchase` (`pur_id`),
  CONSTRAINT `ck_inventory_movements_type` CHECK (`mov_type` IN ('PURCHASE', 'PURCHASE_CANCEL')),
  CONSTRAINT `ck_inventory_movements_quantity` CHECK (
    (`mov_type` = 'PURCHASE' AND `mov_quantity` > 0) OR (`mov_type` = 'PURCHASE_CANCEL' AND `mov_quantity` < 0)
  ),
  CONSTRAINT `ck_inventory_movements_cost` CHECK (`mov_unit_cost` IS NULL OR `mov_unit_cost` >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_inventory_movements`
  ADD CONSTRAINT `tbl_inventory_movements_lot_id` FOREIGN KEY (`lot_id`) REFERENCES `tbl_inventory_lots` (`lot_id`),
  ADD CONSTRAINT `tbl_inventory_movements_pur_id` FOREIGN KEY (`pur_id`) REFERENCES `tbl_purchases` (`pur_id`),
  ADD CONSTRAINT `tbl_inventory_movements_pul_id` FOREIGN KEY (`pul_id`) REFERENCES `tbl_purchase_lines` (`pul_id`),
  ADD CONSTRAINT `tbl_inventory_movements_create_by` FOREIGN KEY (`mov_create_by`) REFERENCES `tbl_users` (`use_id`);

CREATE TABLE `tbl_inventory_serials` (
  `ser_id` int NOT NULL AUTO_INCREMENT,
  `prd_id` int NOT NULL,
  `lot_id` int NOT NULL,
  `ser_serial` varchar(60) NOT NULL,
  `ser_state` varchar(12) NOT NULL DEFAULT 'IN_STOCK',
  `pul_id` int DEFAULT NULL,
  `ser_active` varchar(72) GENERATED ALWAYS AS (IF(`ser_state` <> 'CANCELLED', CONCAT(`prd_id`, '-', `ser_serial`), NULL)) VIRTUAL,
  `ser_create_by` int DEFAULT NULL,
  `ser_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `ser_update_by` int DEFAULT NULL,
  `ser_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`ser_id`),
  UNIQUE INDEX `uq_inventory_serials_active` (`ser_active`),
  INDEX `idx_inventory_serials_lot` (`lot_id`, `ser_state`),
  CONSTRAINT `ck_inventory_serials_state` CHECK (`ser_state` IN ('IN_STOCK', 'SOLD', 'CANCELLED'))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_inventory_serials`
  ADD CONSTRAINT `tbl_inventory_serials_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_inventory_serials_lot_id` FOREIGN KEY (`lot_id`) REFERENCES `tbl_inventory_lots` (`lot_id`),
  ADD CONSTRAINT `tbl_inventory_serials_pul_id` FOREIGN KEY (`pul_id`) REFERENCES `tbl_purchase_lines` (`pul_id`),
  ADD CONSTRAINT `tbl_inventory_serials_create_by` FOREIGN KEY (`ser_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_inventory_serials_update_by` FOREIGN KEY (`ser_update_by`) REFERENCES `tbl_users` (`use_id`);

-- Lo escribe solo la confirmación de una compra (y la anulación lo recalcula).
CREATE TABLE `tbl_supplier_products` (
  `spr_id` int NOT NULL AUTO_INCREMENT,
  `sup_id` int NOT NULL,
  `prd_id` int NOT NULL,
  `spr_last_unit_cost` decimal(18,2) NOT NULL,
  `spr_last_vat_rate` decimal(5,2) NOT NULL,
  `spr_last_invoice_date` date NOT NULL,
  `pur_id` int NOT NULL,
  `spr_update_by` int DEFAULT NULL,
  `spr_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`spr_id`),
  UNIQUE INDEX `uq_supplier_products_supplier_product` (`sup_id`, `prd_id`),
  INDEX `idx_supplier_products_product` (`prd_id`),
  CONSTRAINT `ck_supplier_products_values` CHECK (`spr_last_unit_cost` >= 0 AND `spr_last_vat_rate` >= 0 AND `spr_last_vat_rate` <= 100)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_supplier_products`
  ADD CONSTRAINT `tbl_supplier_products_sup_id` FOREIGN KEY (`sup_id`) REFERENCES `tbl_suppliers` (`sup_id`),
  ADD CONSTRAINT `tbl_supplier_products_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_supplier_products_pur_id` FOREIGN KEY (`pur_id`) REFERENCES `tbl_purchases` (`pur_id`),
  ADD CONSTRAINT `tbl_supplier_products_update_by` FOREIGN KEY (`spr_update_by`) REFERENCES `tbl_users` (`use_id`);
