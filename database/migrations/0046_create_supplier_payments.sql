-- 0046_create_supplier_payments.sql
-- Qué hace:   pagos a proveedores con sus soportes (docs/specs/SPEC_PAGOS_PROVEEDORES.md):
--             - tbl_supplier_payments: el pago (fecha, valor, medio, comprobante). Se registra y se anula.
--             - tbl_supplier_payment_invoices: cuánto de ese pago va a cada factura de compra.
--             - tbl_supplier_payment_attachments: los soportes (foto o PDF), con sus bytes (DEC-046).
--             - tbl_supplier_payment_status_history: historial de la anulación.
--             - motivos de anulación, la página "Pagos a proveedores" y los permisos 320-323.
--             Las compras existentes no cambian: quedan sin pagos (pendientes).
-- Depende de: 0021 (proveedores), 0024 (compras y motivos), 0027 (orden del menú Operación).
-- Asume:      trr_id 28-30, pag_id 304 y per_id 320-323 libres. Coincide con permissions.constants.js,
--             transitionReasons.constants.js y seed.js.

CREATE TABLE `tbl_supplier_payments` (
  `spm_id` int NOT NULL AUTO_INCREMENT,
  `sup_id` int NOT NULL,
  `spm_date` date NOT NULL,
  `spm_amount` decimal(18,2) NOT NULL COMMENT 'Suma de lo aplicado a sus facturas',
  `spm_method` varchar(12) NOT NULL,
  `spm_reference` varchar(60) DEFAULT NULL COMMENT 'Número de la consignación, transferencia o recibo',
  `spm_notes` varchar(500) DEFAULT NULL,
  `spm_state` varchar(12) NOT NULL DEFAULT 'REGISTERED',
  `sta_id` int NOT NULL DEFAULT 1,
  `spm_create_by` int DEFAULT NULL,
  `spm_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `spm_update_by` int DEFAULT NULL,
  `spm_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `spm_delete_by` int DEFAULT NULL,
  `spm_delete_at` timestamp NULL DEFAULT NULL,
  `spm_idempotency_key` char(36) DEFAULT NULL,
  `spm_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`spm_id`),
  UNIQUE INDEX `uq_supplier_payments_idempotency_key` (`spm_idempotency_key`),
  INDEX `idx_supplier_payments_supplier` (`sup_id`, `spm_state`),
  INDEX `idx_supplier_payments_state_date` (`spm_state`, `spm_date`),
  CONSTRAINT `ck_supplier_payments_amount` CHECK (`spm_amount` > 0),
  CONSTRAINT `ck_supplier_payments_method` CHECK (`spm_method` IN ('CASH', 'DEPOSIT', 'TRANSFER')),
  CONSTRAINT `ck_supplier_payments_state` CHECK (`spm_state` IN ('REGISTERED', 'CANCELLED'))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_supplier_payments`
  ADD CONSTRAINT `tbl_supplier_payments_sup_id` FOREIGN KEY (`sup_id`) REFERENCES `tbl_suppliers` (`sup_id`),
  ADD CONSTRAINT `tbl_supplier_payments_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_supplier_payments_create_by` FOREIGN KEY (`spm_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_supplier_payments_update_by` FOREIGN KEY (`spm_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_supplier_payments_delete_by` FOREIGN KEY (`spm_delete_by`) REFERENCES `tbl_users` (`use_id`);

CREATE TABLE `tbl_supplier_payment_invoices` (
  `spi_id` int NOT NULL AUTO_INCREMENT,
  `spm_id` int NOT NULL,
  `pur_id` int NOT NULL,
  `spi_amount` decimal(18,2) NOT NULL,
  PRIMARY KEY (`spi_id`),
  UNIQUE INDEX `uq_supplier_payment_invoices_purchase` (`spm_id`, `pur_id`),
  INDEX `idx_supplier_payment_invoices_purchase` (`pur_id`),
  CONSTRAINT `ck_supplier_payment_invoices_amount` CHECK (`spi_amount` > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_supplier_payment_invoices`
  ADD CONSTRAINT `tbl_supplier_payment_invoices_spm_id` FOREIGN KEY (`spm_id`) REFERENCES `tbl_supplier_payments` (`spm_id`),
  ADD CONSTRAINT `tbl_supplier_payment_invoices_pur_id` FOREIGN KEY (`pur_id`) REFERENCES `tbl_purchases` (`pur_id`);

CREATE TABLE `tbl_supplier_payment_attachments` (
  `spf_id` int NOT NULL AUTO_INCREMENT,
  `spm_id` int NOT NULL,
  `spf_name` varchar(150) NOT NULL,
  `spf_mime` varchar(20) NOT NULL,
  `spf_size` int NOT NULL,
  `spf_data` mediumblob NOT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `spf_create_by` int DEFAULT NULL,
  `spf_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `spf_update_by` int DEFAULT NULL,
  `spf_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `spf_delete_by` int DEFAULT NULL,
  `spf_delete_at` timestamp NULL DEFAULT NULL,
  `spf_idempotency_key` char(36) DEFAULT NULL,
  `spf_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`spf_id`),
  UNIQUE INDEX `uq_supplier_payment_attachments_idempotency_key` (`spf_idempotency_key`),
  INDEX `idx_supplier_payment_attachments_payment` (`spm_id`, `sta_id`),
  CONSTRAINT `ck_supplier_payment_attachments_mime` CHECK (`spf_mime` IN ('image/jpeg', 'application/pdf')),
  CONSTRAINT `ck_supplier_payment_attachments_size` CHECK (`spf_size` BETWEEN 1 AND 5242880)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_supplier_payment_attachments`
  ADD CONSTRAINT `tbl_supplier_payment_attachments_spm_id` FOREIGN KEY (`spm_id`) REFERENCES `tbl_supplier_payments` (`spm_id`),
  ADD CONSTRAINT `tbl_supplier_payment_attachments_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_supplier_payment_attachments_create_by` FOREIGN KEY (`spf_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_supplier_payment_attachments_update_by` FOREIGN KEY (`spf_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_supplier_payment_attachments_delete_by` FOREIGN KEY (`spf_delete_by`) REFERENCES `tbl_users` (`use_id`);

CREATE TABLE `tbl_supplier_payment_status_history` (
  `sph_id` int NOT NULL AUTO_INCREMENT,
  `spm_id` int NOT NULL,
  `sph_action` varchar(20) NOT NULL,
  `sph_from_state` varchar(12) NOT NULL,
  `sph_to_state` varchar(12) NOT NULL,
  `trr_id` int DEFAULT NULL,
  `sph_observation` varchar(500) DEFAULT NULL,
  `sph_create_by` int DEFAULT NULL,
  `sph_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `sph_idempotency_key` char(36) DEFAULT NULL,
  `sph_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`sph_id`),
  UNIQUE INDEX `uq_supplier_payment_history_idempotency_key` (`sph_idempotency_key`),
  INDEX `idx_supplier_payment_history_payment` (`spm_id`, `sph_create_at`),
  CONSTRAINT `ck_supplier_payment_history_states` CHECK (`sph_from_state` = 'REGISTERED' AND `sph_to_state` = 'CANCELLED')
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_supplier_payment_status_history`
  ADD CONSTRAINT `tbl_supplier_payment_history_spm_id` FOREIGN KEY (`spm_id`) REFERENCES `tbl_supplier_payments` (`spm_id`),
  ADD CONSTRAINT `tbl_supplier_payment_history_trr_id` FOREIGN KEY (`trr_id`) REFERENCES `tbl_transition_reasons` (`trr_id`),
  ADD CONSTRAINT `tbl_supplier_payment_history_create_by` FOREIGN KEY (`sph_create_by`) REFERENCES `tbl_users` (`use_id`);

INSERT INTO `tbl_transition_reasons` (`trr_id`, `trr_scope`, `trr_key`, `trr_name`, `trr_requires_observation`, `trr_order`) VALUES
  (28, 'SUPPLIER_PAYMENT_CANCEL', 'TYPING_ERROR', 'Error al registrar', 0, 1),
  (29, 'SUPPLIER_PAYMENT_CANCEL', 'REJECTED', 'El pago fue rechazado o devuelto', 0, 2),
  (30, 'SUPPLIER_PAYMENT_CANCEL', 'OTHER', 'Otro (explicar)', 1, 3);

-- Menú Operación: Compras (1), Pagos a proveedores (2), Existencias (3), Ventas (4).
UPDATE `tbl_pages` SET `pag_order` = 3 WHERE `pag_id` = 302;
UPDATE `tbl_pages` SET `pag_order` = 4 WHERE `pag_id` = 303;
INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (304, 300, 'Pagos a proveedores', '/purchasing/supplierPayments', 'Payments', 2, 'item');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (320, 304, 'purchasing.supplierPayments.view', 'Ver pagos a proveedores'),
  (321, 304, 'purchasing.supplierPayments.create', 'Registrar pagos a proveedores'),
  (322, 304, 'purchasing.supplierPayments.cancel', 'Anular pagos a proveedores'),
  (323, 304, 'purchasing.supplierPayments.export', 'Exportar pagos a proveedores');

INSERT INTO `tbl_page_permissions` (`pag_id`, `per_id`) VALUES (304, 320);

-- Administrador: todos los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`) VALUES (1, 320), (1, 321), (1, 322), (1, 323);

-- Demás perfiles no eliminados: solo el de vista.
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT `pro_id`, 320 FROM `tbl_profiles` WHERE `pro_id` <> 1 AND `sta_id` <> 3;
