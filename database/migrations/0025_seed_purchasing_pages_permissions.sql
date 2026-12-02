-- 0025_seed_purchasing_pages_permissions.sql
-- Qué hace:   siembra el grupo "Operación" del menú con Compras (área purchasing) y Existencias
--             (área inventory), y sus permisos (docs/specs/SPEC_COMPRAS.md, "Permisos y menú").
--             Otorga todos al perfil Administrador (pro_id = 1) y los `view` a los demás perfiles
--             no eliminados, como 0020 y 0022.
-- Depende de: 0024 (tablas de compras e inventario).
-- Asume:      pag_id 300-302 y per_id 300-305 y 400-401 libres. Coinciden con
--             server/src/common/constants/permissions.constants.js y server/prisma/seed.js.

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (300, NULL, 'Operación', NULL, NULL, 20, 'group');

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (301, 300, 'Compras', '/purchasing/purchases', 'ShoppingCart', 1, 'item'),
  (302, 300, 'Existencias', '/inventory/stock', 'Warehouse', 2, 'item');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (300, 301, 'purchasing.purchases.view', 'Ver compras'),
  (301, 301, 'purchasing.purchases.create', 'Registrar compras'),
  (302, 301, 'purchasing.purchases.delete', 'Eliminar borradores de compras'),
  (303, 301, 'purchasing.purchases.confirm', 'Confirmar compras'),
  (304, 301, 'purchasing.purchases.cancel', 'Anular compras'),
  (305, 301, 'purchasing.purchases.export', 'Exportar compras'),
  (400, 302, 'inventory.stock.view', 'Ver existencias'),
  (401, 302, 'inventory.stock.export', 'Exportar existencias');

INSERT INTO `tbl_page_permissions` (`pag_id`, `per_id`) VALUES
  (301, 300),
  (302, 400);

-- Administrador: todos los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT 1, `per_id` FROM `tbl_permissions` WHERE `per_id` BETWEEN 300 AND 305 OR `per_id` BETWEEN 400 AND 401;

-- Demás perfiles no eliminados: solo los de vista.
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT p.`pro_id`, v.`per_id`
FROM `tbl_profiles` p
CROSS JOIN (SELECT 300 AS `per_id` UNION ALL SELECT 400) v
WHERE p.`pro_id` <> 1 AND p.`sta_id` <> 3;
