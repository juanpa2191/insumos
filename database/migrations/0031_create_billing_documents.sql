-- 0031_create_billing_documents.sql
-- Qué hace:   crea las tablas del cobro, etapa 1 (docs/specs/SPEC_COBRO.md y DESGLOSE_COBRO_ETAPA1.md):
--             - tbl_settings.set_value a VARCHAR(2000): los textos de la empresa (descripción, texto
--                                             legal) no caben en 255.
--             - motivos de anulación de la cuenta de cobro (ámbito CHARGE_ACCOUNT_CANCEL).
--             - tbl_billing_documents:        cuenta de cobro (y, en la etapa 2, notas crédito y débito).
--                                             Workflow DRAFT → ISSUED → CANCELLED. Número por tipo,
--                                             asignado al emitir (INV-B2); una cuenta vigente por venta
--                                             (INV-B1, columna generada con UNIQUE). Copias del emisor y
--                                             del cliente en JSON (INV-B3).
--             - tbl_billing_document_lines:   copia de las líneas de la venta para imprimir.
--             - tbl_billing_document_history: historial de estados con motivo e idempotencia.
--             - tbl_company_images:           logo, firma y QR de pago de la empresa (PNG o JPG, ≤ 500 KB).
-- Depende de: 0014 (parámetros), 0024 (motivos), 0026 (ventas).
-- Asume:      las tablas no existen; trr_id 10-12 libres. Los ids de los motivos coinciden con
--             server/src/common/constants/transitionReasons.constants.js y server/prisma/seed.js.

ALTER TABLE `tbl_settings` MODIFY COLUMN `set_value` varchar(2000) NOT NULL;

INSERT INTO `tbl_transition_reasons` (`trr_id`, `trr_scope`, `trr_key`, `trr_name`, `trr_requires_observation`, `trr_order`) VALUES
  (10, 'CHARGE_ACCOUNT_CANCEL', 'DATA_ERROR', 'Error en los datos', 0, 1),
  (11, 'CHARGE_ACCOUNT_CANCEL', 'SALE_REDONE', 'Venta anulada o rehecha', 0, 2),
  (12, 'CHARGE_ACCOUNT_CANCEL', 'OTHER', 'Otro (explicar)', 1, 3);

CREATE TABLE `tbl_billing_documents` (
  `bdo_id` int NOT NULL AUTO_INCREMENT,
  `bdo_type` varchar(20) NOT NULL,
  `bdo_number` int DEFAULT NULL,
  `cus_id` int NOT NULL,
  `sal_id` int DEFAULT NULL,
  `cad_id` int DEFAULT NULL,
  `bdo_parent_id` int DEFAULT NULL,
  `bdo_credit_kind` varchar(10) DEFAULT NULL,
  `trr_id` int DEFAULT NULL,
  `bdo_reason_observation` varchar(500) DEFAULT NULL,
  `bdo_state` varchar(12) NOT NULL DEFAULT 'DRAFT',
  `bdo_issue_date` date NOT NULL,
  `bdo_due_date` date DEFAULT NULL,
  `bdo_subtotal` decimal(18,2) NOT NULL DEFAULT 0,
  `bdo_vat` decimal(18,2) NOT NULL DEFAULT 0,
  `bdo_total` decimal(18,2) NOT NULL DEFAULT 0,
  `bdo_customer_snapshot` json DEFAULT NULL,
  `bdo_issuer_snapshot` json DEFAULT NULL,
  `bdo_issued_at` datetime DEFAULT NULL,
  -- Una cuenta de cobro vigente por venta (INV-B1).
  `bdo_active_sal_id` int GENERATED ALWAYS AS (
    CASE WHEN `bdo_type` = 'CHARGE_ACCOUNT' AND `bdo_state` <> 'CANCELLED' THEN `sal_id` ELSE NULL END
  ) STORED,
  `sta_id` int NOT NULL DEFAULT 1,
  `bdo_create_by` int DEFAULT NULL,
  `bdo_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `bdo_update_by` int DEFAULT NULL,
  `bdo_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `bdo_delete_by` int DEFAULT NULL,
  `bdo_delete_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`bdo_id`),
  UNIQUE INDEX `uq_billing_documents_number` (`bdo_type`, `bdo_number`),
  UNIQUE INDEX `uq_billing_documents_active_sale` (`bdo_active_sal_id`),
  INDEX `idx_billing_documents_state_date` (`sta_id`, `bdo_type`, `bdo_state`, `bdo_issue_date`),
  INDEX `idx_billing_documents_customer` (`cus_id`, `bdo_state`),
  INDEX `idx_billing_documents_sale` (`sal_id`),
  INDEX `idx_billing_documents_parent` (`bdo_parent_id`),
  CONSTRAINT `ck_billing_documents_type` CHECK (`bdo_type` IN ('CHARGE_ACCOUNT', 'CREDIT_NOTE', 'DEBIT_NOTE')),
  CONSTRAINT `ck_billing_documents_state` CHECK (`bdo_state` IN ('DRAFT', 'ISSUED', 'CANCELLED')),
  CONSTRAINT `ck_billing_documents_issued` CHECK ((`bdo_state` = 'DRAFT') = (`bdo_issued_at` IS NULL) AND (`bdo_state` = 'DRAFT') = (`bdo_number` IS NULL)),
  CONSTRAINT `ck_billing_documents_number` CHECK (`bdo_number` IS NULL OR `bdo_number` >= 1),
  -- La cuenta de cobro sale de una venta y no tiene padre; una nota corrige una cuenta y no tiene venta (INV-B7).
  CONSTRAINT `ck_billing_documents_origin` CHECK (
    (`bdo_type` = 'CHARGE_ACCOUNT' AND `sal_id` IS NOT NULL AND `bdo_parent_id` IS NULL AND `bdo_credit_kind` IS NULL)
    OR (`bdo_type` = 'CREDIT_NOTE' AND `sal_id` IS NULL AND `bdo_parent_id` IS NOT NULL AND `bdo_credit_kind` IN ('VALUE', 'RETURN'))
    OR (`bdo_type` = 'DEBIT_NOTE' AND `sal_id` IS NULL AND `bdo_parent_id` IS NOT NULL AND `bdo_credit_kind` IS NULL)
  ),
  CONSTRAINT `ck_billing_documents_delete_draft` CHECK (`sta_id` <> 3 OR `bdo_state` = 'DRAFT'),
  CONSTRAINT `ck_billing_documents_amounts` CHECK (`bdo_subtotal` >= 0 AND `bdo_vat` >= 0 AND `bdo_total` = `bdo_subtotal` + `bdo_vat`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_billing_documents`
  ADD CONSTRAINT `tbl_billing_documents_cus_id` FOREIGN KEY (`cus_id`) REFERENCES `tbl_customers` (`cus_id`),
  ADD CONSTRAINT `tbl_billing_documents_sal_id` FOREIGN KEY (`sal_id`) REFERENCES `tbl_sales` (`sal_id`),
  ADD CONSTRAINT `tbl_billing_documents_cad_id` FOREIGN KEY (`cad_id`) REFERENCES `tbl_customer_addresses` (`cad_id`),
  ADD CONSTRAINT `tbl_billing_documents_parent_id` FOREIGN KEY (`bdo_parent_id`) REFERENCES `tbl_billing_documents` (`bdo_id`),
  ADD CONSTRAINT `tbl_billing_documents_trr_id` FOREIGN KEY (`trr_id`) REFERENCES `tbl_transition_reasons` (`trr_id`),
  ADD CONSTRAINT `tbl_billing_documents_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_billing_documents_create_by` FOREIGN KEY (`bdo_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_billing_documents_update_by` FOREIGN KEY (`bdo_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_billing_documents_delete_by` FOREIGN KEY (`bdo_delete_by`) REFERENCES `tbl_users` (`use_id`);

-- Líneas: copia de lo que se imprime; no cambian una vez emitido el documento (INV-B3).
CREATE TABLE `tbl_billing_document_lines` (
  `bdl_id` int NOT NULL AUTO_INCREMENT,
  `bdo_id` int NOT NULL,
  `bdl_order` int NOT NULL,
  `sll_id` int DEFAULT NULL,
  `prd_id` int DEFAULT NULL,
  `lot_id` int DEFAULT NULL,
  `bdl_item_code` varchar(30) DEFAULT NULL,
  `bdl_name` varchar(200) NOT NULL,
  `bdl_description` varchar(2000) DEFAULT NULL,
  `bdl_concept` varchar(300) DEFAULT NULL,
  `bdl_quantity` int NOT NULL,
  `bdl_unit_price` decimal(18,2) NOT NULL,
  `bdl_vat_rate` decimal(5,2) NOT NULL DEFAULT 0,
  `bdl_subtotal` decimal(18,2) NOT NULL,
  `bdl_vat` decimal(18,2) NOT NULL,
  `bdl_total` decimal(18,2) NOT NULL,
  PRIMARY KEY (`bdl_id`),
  UNIQUE INDEX `uq_billing_document_lines_order` (`bdo_id`, `bdl_order`),
  INDEX `idx_billing_document_lines_sale_line` (`sll_id`),
  CONSTRAINT `ck_billing_document_lines_values` CHECK (
    `bdl_order` >= 1 AND `bdl_quantity` >= 1 AND `bdl_unit_price` >= 0
    AND `bdl_vat_rate` >= 0 AND `bdl_vat_rate` <= 100
    AND `bdl_subtotal` >= 0 AND `bdl_vat` >= 0 AND `bdl_total` = `bdl_subtotal` + `bdl_vat`
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_billing_document_lines`
  ADD CONSTRAINT `tbl_billing_document_lines_bdo_id` FOREIGN KEY (`bdo_id`) REFERENCES `tbl_billing_documents` (`bdo_id`),
  ADD CONSTRAINT `tbl_billing_document_lines_sll_id` FOREIGN KEY (`sll_id`) REFERENCES `tbl_sale_lines` (`sll_id`),
  ADD CONSTRAINT `tbl_billing_document_lines_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_billing_document_lines_lot_id` FOREIGN KEY (`lot_id`) REFERENCES `tbl_inventory_lots` (`lot_id`);

-- Historial: emitir (desde ningún estado) y anular, con motivo e idempotencia.
CREATE TABLE `tbl_billing_document_history` (
  `bdh_id` int NOT NULL AUTO_INCREMENT,
  `bdo_id` int NOT NULL,
  `bdh_action` varchar(20) NOT NULL,
  `bdh_from_state` varchar(12) DEFAULT NULL,
  `bdh_to_state` varchar(12) NOT NULL,
  `trr_id` int DEFAULT NULL,
  `bdh_observation` varchar(500) DEFAULT NULL,
  `bdh_create_by` int DEFAULT NULL,
  `bdh_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `bdh_idempotency_key` char(36) DEFAULT NULL,
  `bdh_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`bdh_id`),
  UNIQUE INDEX `uq_billing_document_history_idempotency_key` (`bdh_idempotency_key`),
  INDEX `idx_billing_document_history_document` (`bdo_id`, `bdh_create_at`),
  CONSTRAINT `ck_billing_document_history_states` CHECK (
    (`bdh_from_state` IS NULL OR `bdh_from_state` IN ('DRAFT', 'ISSUED', 'CANCELLED')) AND `bdh_to_state` IN ('DRAFT', 'ISSUED', 'CANCELLED')
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_billing_document_history`
  ADD CONSTRAINT `tbl_billing_document_history_bdo_id` FOREIGN KEY (`bdo_id`) REFERENCES `tbl_billing_documents` (`bdo_id`),
  ADD CONSTRAINT `tbl_billing_document_history_trr_id` FOREIGN KEY (`trr_id`) REFERENCES `tbl_transition_reasons` (`trr_id`),
  ADD CONSTRAINT `tbl_billing_document_history_create_by` FOREIGN KEY (`bdh_create_by`) REFERENCES `tbl_users` (`use_id`);

-- Imágenes de la empresa para los documentos (DESGLOSE_COBRO_ETAPA1, P3).
CREATE TABLE `tbl_company_images` (
  `cim_key` varchar(20) NOT NULL,
  `cim_mime` varchar(20) NOT NULL,
  `cim_data` mediumblob NOT NULL,
  `cim_size` int NOT NULL,
  `cim_update_by` int DEFAULT NULL,
  `cim_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`cim_key`),
  CONSTRAINT `ck_company_images_key` CHECK (`cim_key` IN ('LOGO', 'SIGNATURE', 'PAYMENT_QR')),
  CONSTRAINT `ck_company_images_mime` CHECK (`cim_mime` IN ('image/png', 'image/jpeg')),
  CONSTRAINT `ck_company_images_size` CHECK (`cim_size` >= 1 AND `cim_size` <= 512000)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_company_images`
  ADD CONSTRAINT `tbl_company_images_update_by` FOREIGN KEY (`cim_update_by`) REFERENCES `tbl_users` (`use_id`);
