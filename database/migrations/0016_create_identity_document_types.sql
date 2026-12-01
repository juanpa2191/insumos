-- 0016_create_identity_document_types.sql
-- Qué hace:   crea tbl_identity_document_types y siembra los 4 tipos de documento de identidad de
--             los clientes (docs/specs/SPEC_CLIENTES.md). Catálogo versionado con el código, como
--             tbl_product_types: sus indicadores cambian las reglas del cliente, así que un tipo
--             nuevo es una migración, no una pantalla. Sin autoría (DATABASE_STANDARD, "Tablas exentas").
--             - idt_dian_code:           código del tipo en la factura electrónica (DIAN).
--             - idt_uses_check_digit:    el servidor calcula el dígito de verificación (NIT).
--             - idt_allows_legal_person: admite persona jurídica; si no, el cliente es persona natural.
-- Depende de: bdtemplate.sql.
-- Asume:      la tabla no existe. Los ids y las claves coinciden con
--             server/src/common/constants/identityDocumentTypes.constants.js y server/prisma/seed.js.

CREATE TABLE `tbl_identity_document_types` (
  `idt_id` int NOT NULL,
  `idt_key` varchar(10) NOT NULL,
  `idt_name` varchar(60) NOT NULL,
  `idt_dian_code` char(2) NOT NULL,
  `idt_uses_check_digit` tinyint(1) NOT NULL DEFAULT 0,
  `idt_allows_legal_person` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`idt_id`),
  UNIQUE INDEX `uq_identity_document_types_key` (`idt_key`),
  CONSTRAINT `ck_identity_document_types_flags` CHECK (`idt_uses_check_digit` IN (0, 1) AND `idt_allows_legal_person` IN (0, 1))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

INSERT INTO `tbl_identity_document_types` (`idt_id`, `idt_key`, `idt_name`, `idt_dian_code`, `idt_uses_check_digit`, `idt_allows_legal_person`) VALUES
  (1, 'NIT', 'NIT', '31', 1, 1),
  (2, 'CC', 'Cédula de ciudadanía', '13', 0, 0),
  (3, 'CE', 'Cédula de extranjería', '22', 0, 0),
  (4, 'PA', 'Pasaporte', '41', 0, 0);
