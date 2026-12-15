-- 0045_create_received_invoices.sql
-- Qué hace:   facturas de compra que llegan por correo (docs/specs/SPEC_FACTURAS_CORREO.md):
--             - tbl_invoice_mails: un registro por correo leído del buzón, con su resultado. Registro técnico
--               que solo se inserta o se vuelve a evaluar: sin estado, sin borrado y sin autor (lo crea el sistema).
--             - tbl_received_invoices: la factura electrónica recibida, con su XML, hasta que alguien la
--               registra como compra o la descarta. No toca el inventario.
--             - tbl_received_invoice_status_history: historial de sus transiciones.
--             - motivos para descartar, permisos 310 y 311, parámetro de la fecha de corte y dos tipos de aviso.
-- Depende de: 0014 (parámetros), 0024 (compras y motivos), 0036 (notificaciones).
-- Asume:      trr_id 24-27, per_id 310-311 y set_id 20 libres. Coincide con permissions.constants.js,
--             transitionReasons.constants.js, settings.constants.js y seed.js.

CREATE TABLE `tbl_invoice_mails` (
  `ima_id` int NOT NULL AUTO_INCREMENT,
  `ima_uid_validity` bigint NOT NULL COMMENT 'UIDVALIDITY del buzón (IMAP)',
  `ima_uid` bigint NOT NULL COMMENT 'UID del correo en el buzón (IMAP)',
  `ima_from` varchar(200) DEFAULT NULL,
  `ima_subject` varchar(200) DEFAULT NULL,
  `ima_received_at` datetime DEFAULT NULL,
  `ima_result` varchar(20) NOT NULL,
  `ima_detail` varchar(300) DEFAULT NULL,
  `ima_skipped_issue_date` date DEFAULT NULL COMMENT 'Emisión más reciente entre sus facturas anteriores a la fecha de corte',
  `ima_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`ima_id`),
  UNIQUE INDEX `uq_invoice_mails_uid` (`ima_uid_validity`, `ima_uid`),
  INDEX `idx_invoice_mails_received` (`ima_received_at`),
  CONSTRAINT `ck_invoice_mails_result` CHECK (`ima_result` IN ('RECEIVED', 'DUPLICATED', 'BEFORE_CUTOFF', 'OTHER_BUYER', 'UNREADABLE', 'NOT_INVOICE'))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE `tbl_received_invoices` (
  `rin_id` int NOT NULL AUTO_INCREMENT,
  `ima_id` int NOT NULL,
  `rin_cufe` varchar(96) NOT NULL COMMENT 'Código único de la factura electrónica (DIAN)',
  `rin_supplier_nit` varchar(20) DEFAULT NULL,
  `rin_supplier_name` varchar(200) DEFAULT NULL,
  `rin_invoice_number` varchar(40) DEFAULT NULL,
  `rin_issue_date` date NOT NULL,
  `rin_total` decimal(18,2) DEFAULT NULL,
  `rin_line_count` int NOT NULL DEFAULT 0,
  `rin_xml` mediumtext NOT NULL,
  `rin_state` varchar(12) NOT NULL DEFAULT 'PENDING',
  `pur_id` int DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `rin_create_by` int DEFAULT NULL,
  `rin_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `rin_update_by` int DEFAULT NULL,
  `rin_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `rin_delete_by` int DEFAULT NULL,
  `rin_delete_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`rin_id`),
  UNIQUE INDEX `uq_received_invoices_cufe` (`rin_cufe`),
  UNIQUE INDEX `uq_received_invoices_purchase` (`pur_id`),
  INDEX `idx_received_invoices_state_date` (`rin_state`, `rin_issue_date`),
  CONSTRAINT `ck_received_invoices_state` CHECK (`rin_state` IN ('PENDING', 'REGISTERED', 'DISCARDED')),
  CONSTRAINT `ck_received_invoices_purchase` CHECK ((`rin_state` = 'REGISTERED') = (`pur_id` IS NOT NULL))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_received_invoices`
  ADD CONSTRAINT `tbl_received_invoices_ima_id` FOREIGN KEY (`ima_id`) REFERENCES `tbl_invoice_mails` (`ima_id`),
  ADD CONSTRAINT `tbl_received_invoices_pur_id` FOREIGN KEY (`pur_id`) REFERENCES `tbl_purchases` (`pur_id`),
  ADD CONSTRAINT `tbl_received_invoices_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_received_invoices_create_by` FOREIGN KEY (`rin_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_received_invoices_update_by` FOREIGN KEY (`rin_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_received_invoices_delete_by` FOREIGN KEY (`rin_delete_by`) REFERENCES `tbl_users` (`use_id`);

CREATE TABLE `tbl_received_invoice_status_history` (
  `rsh_id` int NOT NULL AUTO_INCREMENT,
  `rin_id` int NOT NULL,
  `rsh_action` varchar(20) NOT NULL,
  `rsh_from_state` varchar(12) NOT NULL,
  `rsh_to_state` varchar(12) NOT NULL,
  `trr_id` int DEFAULT NULL,
  `rsh_observation` varchar(500) DEFAULT NULL,
  `rsh_create_by` int DEFAULT NULL,
  `rsh_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `rsh_idempotency_key` char(36) DEFAULT NULL,
  `rsh_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`rsh_id`),
  UNIQUE INDEX `uq_received_invoice_history_idempotency_key` (`rsh_idempotency_key`),
  INDEX `idx_received_invoice_history_invoice` (`rin_id`, `rsh_create_at`),
  CONSTRAINT `ck_received_invoice_history_states` CHECK (
    `rsh_from_state` IN ('PENDING', 'REGISTERED', 'DISCARDED') AND `rsh_to_state` IN ('PENDING', 'REGISTERED', 'DISCARDED')
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_received_invoice_status_history`
  ADD CONSTRAINT `tbl_received_invoice_history_rin_id` FOREIGN KEY (`rin_id`) REFERENCES `tbl_received_invoices` (`rin_id`),
  ADD CONSTRAINT `tbl_received_invoice_history_trr_id` FOREIGN KEY (`trr_id`) REFERENCES `tbl_transition_reasons` (`trr_id`),
  ADD CONSTRAINT `tbl_received_invoice_history_create_by` FOREIGN KEY (`rsh_create_by`) REFERENCES `tbl_users` (`use_id`);

INSERT INTO `tbl_transition_reasons` (`trr_id`, `trr_scope`, `trr_key`, `trr_name`, `trr_requires_observation`, `trr_order`) VALUES
  (24, 'INVOICE_DISCARD', 'NOT_MERCHANDISE', 'No es mercancía (servicio o gasto)', 0, 1),
  (25, 'INVOICE_DISCARD', 'ALREADY_REGISTERED', 'La compra ya estaba registrada', 0, 2),
  (26, 'INVOICE_DISCARD', 'NOT_RECEIVED', 'La mercancía no llegó', 0, 3),
  (27, 'INVOICE_DISCARD', 'OTHER', 'Otro (explicar)', 1, 4);

INSERT INTO `tbl_settings` (`set_id`, `set_key`, `set_name`, `set_value`) VALUES
  (20, 'INVOICE_MAIL_CUTOFF_DATE', 'Fecha de corte de facturas por correo', '2027-01-01');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (310, 301, 'purchasing.receivedInvoices.discard', 'Descartar facturas recibidas'),
  (311, 301, 'purchasing.receivedInvoices.reopen', 'Reabrir facturas recibidas');

-- Administrador: los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`) VALUES (1, 310), (1, 311);

ALTER TABLE `tbl_notifications` DROP CHECK `ck_notifications_type`;
ALTER TABLE `tbl_notifications`
  ADD CONSTRAINT `ck_notifications_type` CHECK (`ntf_type` IN ('LOT_EXPIRING', 'LOT_EXPIRED', 'LOW_STOCK', 'EMAIL_FAILED', 'INVOICE_RECEIVED', 'INVOICE_MAIL_FAILED'));
