-- 0004_create_product_types.sql
-- Qué hace:   crea tbl_product_types y siembra los 7 tipos de producto. Es un catálogo versionado
--             con el código (como tbl_status): sus indicadores cambian el formulario y las reglas
--             del producto, así que un tipo nuevo es una migración, no una pantalla. Sin autoría
--             (DATABASE_STANDARD, "Tablas exentas").
--             - pty_uses_serial:       sus productos registran número de serie (opcional) al recibir.
--             - pty_is_medication:     pide forma farmacéutica, principios activos y vías.
--             - pty_tracks_stock:      maneja inventario (0 = servicio, por ejemplo el domicilio).
--             - pty_default_tracks_*:  valor inicial de "maneja lote" y "maneja vencimiento".
-- Depende de: bdtemplate.sql.
-- Asume:      la tabla no existe. Los ids y las claves coinciden con
--             server/src/common/constants/productTypes.constants.js y server/prisma/seed.js.

CREATE TABLE `tbl_product_types` (
  `pty_id` int NOT NULL,
  `pty_key` varchar(30) NOT NULL,
  `pty_name` varchar(60) NOT NULL,
  `pty_uses_serial` tinyint(1) NOT NULL DEFAULT 0,
  `pty_is_medication` tinyint(1) NOT NULL DEFAULT 0,
  `pty_tracks_stock` tinyint(1) NOT NULL DEFAULT 1,
  `pty_default_tracks_lot` tinyint(1) NOT NULL DEFAULT 1,
  `pty_default_tracks_expiry` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`pty_id`),
  UNIQUE INDEX `uq_product_types_key` (`pty_key`),
  CONSTRAINT `ck_product_types_flags` CHECK (
    `pty_uses_serial` IN (0, 1) AND `pty_is_medication` IN (0, 1) AND `pty_tracks_stock` IN (0, 1)
    AND `pty_default_tracks_lot` IN (0, 1) AND `pty_default_tracks_expiry` IN (0, 1)
  ),
  CONSTRAINT `ck_product_types_expiry_needs_lot` CHECK (`pty_default_tracks_expiry` = 0 OR `pty_default_tracks_lot` = 1),
  CONSTRAINT `ck_product_types_service` CHECK (
    `pty_tracks_stock` = 1 OR (`pty_uses_serial` = 0 AND `pty_default_tracks_lot` = 0 AND `pty_default_tracks_expiry` = 0)
  )
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

INSERT INTO `tbl_product_types` (`pty_id`, `pty_key`, `pty_name`, `pty_uses_serial`, `pty_is_medication`, `pty_tracks_stock`, `pty_default_tracks_lot`, `pty_default_tracks_expiry`) VALUES
  (1, 'MEDICAL_SUPPLY', 'Insumo médico', 0, 0, 1, 1, 1),
  (2, 'MEDICATION', 'Medicamento', 0, 1, 1, 1, 1),
  (3, 'EQUIPMENT', 'Equipo médico', 1, 0, 1, 0, 0),
  (4, 'INSTRUMENT', 'Instrumental', 0, 0, 1, 1, 0),
  (5, 'LAB_REAGENT', 'Reactivo e insumo de laboratorio', 0, 0, 1, 1, 1),
  (6, 'CHEMICAL', 'Químico', 0, 0, 1, 1, 1),
  (7, 'SERVICE', 'Servicio', 0, 0, 0, 0, 0);
