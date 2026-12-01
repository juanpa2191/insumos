-- 0019_create_customer_addresses.sql
-- Qué hace:   crea tbl_customer_addresses: las direcciones de entrega de un cliente, cada una en un
--             municipio de la DIVIPOLA. Una es la principal (la que imprime la cuenta de cobro y la
--             que se propone al vender); el service garantiza al menos una y exactamente una
--             principal. Se guardan junto con el cliente y sus cambios quedan en la bitácora del
--             cliente: sin autoría ni estado propios (como tbl_product_ingredients).
-- Depende de: 0017 (municipios), 0018 (tbl_customers).
-- Asume:      la tabla no existe.

CREATE TABLE `tbl_customer_addresses` (
  `cad_id` int NOT NULL AUTO_INCREMENT,
  `cus_id` int NOT NULL,
  `cad_name` varchar(80) NOT NULL,
  `cad_address` varchar(200) NOT NULL,
  `mun_id` int NOT NULL,
  `cad_phone` varchar(30) DEFAULT NULL,
  `cad_delivery_notes` varchar(300) DEFAULT NULL,
  `cad_is_main` tinyint(1) NOT NULL DEFAULT 0,
  `cad_order` int NOT NULL,
  PRIMARY KEY (`cad_id`),
  INDEX `idx_customer_addresses_customer` (`cus_id`, `cad_order`),
  INDEX `idx_customer_addresses_municipality` (`mun_id`),
  CONSTRAINT `ck_customer_addresses_flags` CHECK (`cad_is_main` IN (0, 1) AND `cad_order` >= 1)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE `tbl_customer_addresses`
  ADD CONSTRAINT `tbl_customer_addresses_cus_id` FOREIGN KEY (`cus_id`) REFERENCES `tbl_customers` (`cus_id`),
  ADD CONSTRAINT `tbl_customer_addresses_mun_id` FOREIGN KEY (`mun_id`) REFERENCES `tbl_municipalities` (`mun_id`);
