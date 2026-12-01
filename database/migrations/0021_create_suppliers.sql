-- 0021_create_suppliers.sql
-- Qué hace:   crea tbl_suppliers, las empresas y personas a las que se les compra
--             (docs/specs/SPEC_PROVEEDORES.md): documento con dígito de verificación calculado por el
--             servidor, tipo de persona, razón social, contacto y una sola dirección en un municipio de
--             la DIVIPOLA. Documento (tipo + número) único entre no eliminados. Las reglas que
--             dependen del tipo de documento las aplica el service, como en clientes.
-- Depende de: 0016 (tipos de documento), 0017 (municipios).
-- Asume:      la tabla no existe. Nace vacía.

CREATE TABLE `tbl_suppliers` (
  `sup_id` int NOT NULL AUTO_INCREMENT,
  `idt_id` int NOT NULL,
  `sup_document_number` varchar(20) NOT NULL,
  `sup_check_digit` char(1) DEFAULT NULL,
  `sup_person_type` varchar(10) NOT NULL,
  `sup_business_name` varchar(150) NOT NULL,
  `sup_trade_name` varchar(150) DEFAULT NULL,
  `sup_phone` varchar(30) DEFAULT NULL,
  `sup_email` varchar(120) DEFAULT NULL,
  `sup_address` varchar(200) NOT NULL,
  `mun_id` int NOT NULL,
  `sta_id` int NOT NULL DEFAULT 1,
  `sup_document_active` varchar(32) GENERATED ALWAYS AS (IF(`sta_id` <> 3, CONCAT(`idt_id`, '-', `sup_document_number`), NULL)) VIRTUAL,
  `sup_create_by` int DEFAULT NULL,
  `sup_create_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `sup_update_by` int DEFAULT NULL,
  `sup_update_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `sup_delete_by` int DEFAULT NULL,
  `sup_delete_at` timestamp NULL DEFAULT NULL,
  `sup_idempotency_key` char(36) DEFAULT NULL,
  `sup_idempotency_hash` char(64) DEFAULT NULL,
  PRIMARY KEY (`sup_id`),
  UNIQUE INDEX `uq_suppliers_document_active` (`sup_document_active`),
  UNIQUE INDEX `uq_suppliers_idempotency_key` (`sup_idempotency_key`),
  INDEX `idx_suppliers_status_name` (`sta_id`, `sup_business_name`),
  INDEX `idx_suppliers_document` (`sup_document_number`),
  CONSTRAINT `ck_suppliers_person_type` CHECK (`sup_person_type` IN ('NATURAL', 'LEGAL')),
  CONSTRAINT `ck_suppliers_check_digit` CHECK (`sup_check_digit` IS NULL OR `sup_check_digit` BETWEEN '0' AND '9')
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_suppliers`
  ADD CONSTRAINT `tbl_suppliers_idt_id` FOREIGN KEY (`idt_id`) REFERENCES `tbl_identity_document_types` (`idt_id`),
  ADD CONSTRAINT `tbl_suppliers_mun_id` FOREIGN KEY (`mun_id`) REFERENCES `tbl_municipalities` (`mun_id`),
  ADD CONSTRAINT `tbl_suppliers_sta_id` FOREIGN KEY (`sta_id`) REFERENCES `tbl_status` (`sta_id`),
  ADD CONSTRAINT `tbl_suppliers_create_by` FOREIGN KEY (`sup_create_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_suppliers_update_by` FOREIGN KEY (`sup_update_by`) REFERENCES `tbl_users` (`use_id`),
  ADD CONSTRAINT `tbl_suppliers_delete_by` FOREIGN KEY (`sup_delete_by`) REFERENCES `tbl_users` (`use_id`);
