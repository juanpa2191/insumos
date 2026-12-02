-- 0026_create_sales.sql
-- Qué hace:   crea las tablas de ventas (docs/specs/SPEC_VENTAS.md):
--             - motivos de anulación de venta (ámbito SALE_CANCEL) en tbl_transition_reasons.
--             - tbl_customer_addresses.cad_active: una dirección que ya usa una venta se desactiva
--                                             en lugar de borrarse (cierra la deuda de SPEC_CLIENTES).
--             - tbl_sales:                    la venta = despacho. Workflow DRAFT → DISPATCHED →
--                                             CANCELLED en sal_state; sta_id solo marca el borrador
--                                             eliminado (INV-V1).
--             - tbl_sale_lines:               producto, lote (nulo en servicios), cantidad, precio,
--                                             IVA (0 hoy) y costo del lote al despachar.
--             - tbl_sale_line_serials:        seriales vendidos de los equipos.
--             - tbl_sale_status_history:      historial de estados con motivo e idempotencia.
--             - tbl_inventory_movements:      columnas sal_id y sll_id; tipos SALE (resta) y
--                                             SALE_CANCEL (suma).
-- Depende de: 0019 (direcciones de clientes), 0024 (inventario y motivos).
-- Asume:      las tablas de ventas no existen; trr_id 5-9 libres. Los ids de los motivos coinciden
--             con server/src/common/constants/transitionReasons.constants.js y server/prisma/seed.js.

INSERT INTO `tbl_transition_reasons` (`trr_id`, `trr_scope`, `trr_key`, `trr_name`, `trr_requires_observation`, `trr_order`) VALUES
  (5, 'SALE_CANCEL', 'TYPING_ERROR', 'Error al registrar', 0, 1),
  (6, 'SALE_CANCEL', 'DUPLICATED', 'Venta registrada dos veces', 0, 2),
  (7, 'SALE_CANCEL', 'CUSTOMER_RETURN', 'Devolución total del cliente', 0, 3),
  (8, 'SALE_CANCEL', 'NOT_DELIVERED', 'No se entregó', 0, 4),
  (9, 'SALE_CANCEL', 'OTHER', 'Otro (explicar)', 1, 5);

ALTER TABLE `tbl_customer_addresses`
  ADD COLUMN `cad_active` tinyint(1) NOT NULL DEFAULT 1 AFTER `cad_is_main`,
  ADD CONSTRAINT `ck_customer_addresses_active` CHECK (`cad_active` IN (0, 1) AND (`cad_active` = 1 OR `cad_is_main` = 0));

CREATE TABLE `tbl_sales` (
  `sal_id` int NOT NULL AUTO_INCREMENT,
  `cus_id` int NOT NULL,
  `cad_id` int NOT NULL,
  `sal_date` date NOT NULL,
  `sal_state` varchar(12) NOT NULL DEFAULT 'DRAFT',
  `sal_subtotal` decimal(18,2) NOT NULL DEFAULT 0,
  `sal_vat` decimal(18,2) NOT NULL DEFAULT 0,
  `sal_total` decimal(18,2) NOT NULL DEFAULT 0,
  `sal_notes` varchar(500) DEFAULT NULL,
  `sal_dispatched_at` datetime DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `sal_create_by` int DEFAULT NULL,
  `sal_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `sal_update_by` int DEFAULT NULL,
  `sal_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `sal_delete_by` int DEFAULT NULL,
  `sal_delete_at` timestamp NULL DEFAULT NULL,
  `sal_idempotency_key` char(36) DEFAULT NULL,
  `sal_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`sal_id`),
  UNIQUE INDEX `uq_sales_idempotency_key` (`sal_idempotency_key`),
  INDEX `idx_sales_state_date` (`sta_id`, `sal_state`, `sal_date`),
  INDEX `idx_sales_customer` (`cus_id`, `sal_state`),
  CONSTRAINT `ck_sales_state` CHECK (`sal_state` IN ('DRAFT', 'DISPATCHED', 'CANCELLED')),
  CONSTRAINT `ck_sales_dispatched_at` CHECK ((`sal_state` = 'DRAFT') = (`sal_dispatched_at` IS NULL)),
  CONSTRAINT `ck_sales_delete_draft` CHECK (`sta_id` <> 3 OR `sal_state` = 'DRAFT'),
  CONSTRAINT `ck_sales_amounts` CHECK (`sal_subtotal` >= 0 AND `sal_vat` >= 0 AND `sal_total` >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_sales`
  ADD CONSTRAINT `tbl_sales_cus_id` FOREIGN KEY (`cus_id`) REFERENCES `tbl_customers` (`cus_id`),
  ADD CONSTRAINT `tbl_sales_cad_id` FOREIGN KEY (`cad_id`) REFERENCES `tbl_customer_addresses` (`cad_id`),
  ADD CONSTRAINT `tbl_sales_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_sales_create_by` FOREIGN KEY (`sal_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_sales_update_by` FOREIGN KEY (`sal_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_sales_delete_by` FOREIGN KEY (`sal_delete_by`) REFERENCES `tbl_users` (`use_id`);

-- Líneas: se guardan enteras con la venta mientras es borrador; sin autoría propia.
CREATE TABLE `tbl_sale_lines` (
  `sll_id` int NOT NULL AUTO_INCREMENT,
  `sal_id` int NOT NULL,
  `sll_order` int NOT NULL,
  `prd_id` int NOT NULL,
  `lot_id` int DEFAULT NULL,
  `sll_quantity` int NOT NULL,
  `sll_unit_price` decimal(18,2) NOT NULL,
  `sll_vat_rate` decimal(5,2) NOT NULL DEFAULT 0,
  `sll_subtotal` decimal(18,2) NOT NULL,
  `sll_vat` decimal(18,2) NOT NULL,
  `sll_total` decimal(18,2) NOT NULL,
  `sll_unit_cost` decimal(18,2) DEFAULT NULL,
  PRIMARY KEY (`sll_id`),
  UNIQUE INDEX `uq_sale_lines_order` (`sal_id`, `sll_order`),
  INDEX `idx_sale_lines_product` (`prd_id`),
  INDEX `idx_sale_lines_lot` (`lot_id`),
  CONSTRAINT `ck_sale_lines_values` CHECK (
    `sll_order` >= 1 AND `sll_quantity` >= 1 AND `sll_unit_price` >= 0
    AND `sll_vat_rate` >= 0 AND `sll_vat_rate` <= 100
    AND `sll_subtotal` >= 0 AND `sll_vat` >= 0 AND `sll_total` = `sll_subtotal` + `sll_vat`
    AND (`sll_unit_cost` IS NULL OR `sll_unit_cost` >= 0)
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_sale_lines`
  ADD CONSTRAINT `tbl_sale_lines_sal_id` FOREIGN KEY (`sal_id`) REFERENCES `tbl_sales` (`sal_id`),
  ADD CONSTRAINT `tbl_sale_lines_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_sale_lines_lot_id` FOREIGN KEY (`lot_id`) REFERENCES `tbl_inventory_lots` (`lot_id`);

CREATE TABLE `tbl_sale_line_serials` (
  `sls_id` int NOT NULL AUTO_INCREMENT,
  `sll_id` int NOT NULL,
  `ser_id` int NOT NULL,
  PRIMARY KEY (`sls_id`),
  UNIQUE INDEX `uq_sale_line_serials_serial` (`sll_id`, `ser_id`),
  INDEX `idx_sale_line_serials_serial` (`ser_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_sale_line_serials`
  ADD CONSTRAINT `tbl_sale_line_serials_sll_id` FOREIGN KEY (`sll_id`) REFERENCES `tbl_sale_lines` (`sll_id`),
  ADD CONSTRAINT `tbl_sale_line_serials_ser_id` FOREIGN KEY (`ser_id`) REFERENCES `tbl_inventory_serials` (`ser_id`);

CREATE TABLE `tbl_sale_status_history` (
  `ssh_id` int NOT NULL AUTO_INCREMENT,
  `sal_id` int NOT NULL,
  `ssh_action` varchar(20) NOT NULL,
  `ssh_from_state` varchar(12) NOT NULL,
  `ssh_to_state` varchar(12) NOT NULL,
  `trr_id` int DEFAULT NULL,
  `ssh_observation` varchar(500) DEFAULT NULL,
  `ssh_create_by` int DEFAULT NULL,
  `ssh_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `ssh_idempotency_key` char(36) DEFAULT NULL,
  `ssh_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`ssh_id`),
  UNIQUE INDEX `uq_sale_status_history_idempotency_key` (`ssh_idempotency_key`),
  INDEX `idx_sale_status_history_sale` (`sal_id`, `ssh_create_at`),
  CONSTRAINT `ck_sale_status_history_states` CHECK (
    `ssh_from_state` IN ('DRAFT', 'DISPATCHED', 'CANCELLED') AND `ssh_to_state` IN ('DRAFT', 'DISPATCHED', 'CANCELLED')
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_sale_status_history`
  ADD CONSTRAINT `tbl_sale_status_history_sal_id` FOREIGN KEY (`sal_id`) REFERENCES `tbl_sales` (`sal_id`),
  ADD CONSTRAINT `tbl_sale_status_history_trr_id` FOREIGN KEY (`trr_id`) REFERENCES `tbl_transition_reasons` (`trr_id`),
  ADD CONSTRAINT `tbl_sale_status_history_create_by` FOREIGN KEY (`ssh_create_by`) REFERENCES `tbl_users` (`use_id`);

-- Kardex: salidas por venta y su anulación.
ALTER TABLE `tbl_inventory_movements`
  DROP CHECK `ck_inventory_movements_type`,
  DROP CHECK `ck_inventory_movements_quantity`;

ALTER TABLE `tbl_inventory_movements`
  ADD COLUMN `sal_id` int DEFAULT NULL AFTER `pul_id`,
  ADD COLUMN `sll_id` int DEFAULT NULL AFTER `sal_id`,
  ADD INDEX `idx_inventory_movements_sale` (`sal_id`),
  ADD CONSTRAINT `ck_inventory_movements_type` CHECK (`mov_type` IN ('PURCHASE', 'PURCHASE_CANCEL', 'SALE', 'SALE_CANCEL')),
  ADD CONSTRAINT `ck_inventory_movements_quantity` CHECK (
    (`mov_type` IN ('PURCHASE', 'SALE_CANCEL') AND `mov_quantity` > 0)
    OR (`mov_type` IN ('PURCHASE_CANCEL', 'SALE') AND `mov_quantity` < 0)
  ),
  ADD CONSTRAINT `tbl_inventory_movements_sal_id` FOREIGN KEY (`sal_id`) REFERENCES `tbl_sales` (`sal_id`),
  ADD CONSTRAINT `tbl_inventory_movements_sll_id` FOREIGN KEY (`sll_id`) REFERENCES `tbl_sale_lines` (`sll_id`);
