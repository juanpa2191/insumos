-- 0013_create_product_routes.sql
-- Qué hace:   crea tbl_product_routes, la tabla puente N:M entre un medicamento y sus vías de
--             administración (DATABASE_STANDARD, regla 11). Se sincroniza por diferencia junto con
--             el producto (COMPLEX_CRUD); sus cambios quedan en la bitácora del producto. Sin
--             columnas de autoría (tabla de unión, "Tablas exentas").
-- Depende de: 0010 (tbl_administration_routes), 0011 (tbl_products).
-- Asume:      la tabla no existe.

CREATE TABLE `tbl_product_routes` (
  `prd_id` int NOT NULL,
  `adr_id` int NOT NULL,
  PRIMARY KEY (`prd_id`, `adr_id`),
  INDEX `idx_product_routes_route` (`adr_id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_product_routes`
  ADD CONSTRAINT `tbl_product_routes_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`),
  ADD CONSTRAINT `tbl_product_routes_adr_id` FOREIGN KEY (`adr_id`) REFERENCES `tbl_administration_routes` (`adr_id`);
