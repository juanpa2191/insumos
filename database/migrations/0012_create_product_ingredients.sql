-- 0012_create_product_ingredients.sql
-- Qué hace:   crea tbl_product_ingredients: principios activos de un medicamento, con su
--             concentración y su orden (Berodual: fenoterol + ipratropio). Es una lista que vive
--             dentro del producto: se guarda entera junto con él, en la misma transacción, y sus
--             cambios quedan en la bitácora del producto. Por eso no lleva columnas de autoría ni
--             estado (como las tablas de unión, DATABASE_STANDARD, "Tablas exentas").
-- Depende de: 0011 (tbl_products).
-- Asume:      la tabla no existe.

CREATE TABLE `tbl_product_ingredients` (
  `pin_id` int NOT NULL AUTO_INCREMENT,
  `prd_id` int NOT NULL,
  `pin_name` varchar(150) NOT NULL,
  `pin_concentration` varchar(100) DEFAULT NULL,
  `pin_order` int NOT NULL,
  PRIMARY KEY (`pin_id`),
  UNIQUE INDEX `uq_product_ingredients_order` (`prd_id`, `pin_order`),
  CONSTRAINT `ck_product_ingredients_order` CHECK (`pin_order` >= 1)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_product_ingredients`
  ADD CONSTRAINT `tbl_product_ingredients_prd_id` FOREIGN KEY (`prd_id`) REFERENCES `tbl_products` (`prd_id`);
