-- 0018_create_customers.sql
-- Qué hace:   crea tbl_customers, las empresas y personas a las que se les vende
--             (docs/specs/SPEC_CLIENTES.md): documento con dígito de verificación calculado por el
--             servidor, tipo de persona, razón social, contacto y el solicitante del servicio que
--             imprime la cuenta de cobro. Documento (tipo + número) único entre no eliminados.
--             Las reglas que dependen del tipo de documento (dígito, persona natural forzada) las
--             aplica el service.
-- Depende de: 0016 (tipos de documento).
-- Asume:      la tabla no existe. Nace vacía.

CREATE TABLE `tbl_customers` (
  `cus_id` int NOT NULL AUTO_INCREMENT,
  `idt_id` int NOT NULL,
  `cus_document_number` varchar(20) NOT NULL,
  `cus_check_digit` char(1) DEFAULT NULL,
  `cus_person_type` varchar(10) NOT NULL,
  `cus_business_name` varchar(150) NOT NULL,
  `cus_trade_name` varchar(150) DEFAULT NULL,
  `cus_phone` varchar(30) DEFAULT NULL,
  `cus_email` varchar(120) DEFAULT NULL,
  `cus_contact_name` varchar(120) DEFAULT NULL,
  `cus_contact_phone` varchar(30) DEFAULT NULL,
  `cus_notes` varchar(500) DEFAULT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `cus_document_active` varchar(32) GENERATED ALWAYS AS (IF(`sta_id` <> 3, CONCAT(`idt_id`, '-', `cus_document_number`), NULL)) VIRTUAL,
  `cus_create_by` int DEFAULT NULL,
  `cus_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `cus_update_by` int DEFAULT NULL,
  `cus_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `cus_delete_by` int DEFAULT NULL,
  `cus_delete_at` timestamp NULL DEFAULT NULL,
  `cus_idempotency_key` char(36) DEFAULT NULL,
  `cus_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`cus_id`),
  UNIQUE INDEX `uq_customers_document_active` (`cus_document_active`),
  UNIQUE INDEX `uq_customers_idempotency_key` (`cus_idempotency_key`),
  INDEX `idx_customers_status_name` (`sta_id`, `cus_business_name`),
  INDEX `idx_customers_document` (`cus_document_number`),
  CONSTRAINT `ck_customers_person_type` CHECK (`cus_person_type` IN ('NATURAL', 'LEGAL')),
  CONSTRAINT `ck_customers_check_digit` CHECK (`cus_check_digit` IS NULL OR `cus_check_digit` BETWEEN '0' AND '9')
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_customers`
  ADD CONSTRAINT `tbl_customers_idt_id` FOREIGN KEY (`idt_id`) REFERENCES `tbl_identity_document_types` (`idt_id`),
  ADD CONSTRAINT `tbl_customers_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_customers_create_by` FOREIGN KEY (`cus_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_customers_update_by` FOREIGN KEY (`cus_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_customers_delete_by` FOREIGN KEY (`cus_delete_by`) REFERENCES `tbl_users` (`use_id`);
