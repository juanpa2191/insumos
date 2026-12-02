-- 0027_seed_sales_pages_permissions.sql
-- Qué hace:   siembra la página Ventas (área sales) dentro del grupo "Operación" y sus permisos
--             (docs/specs/SPEC_VENTAS.md, "Permisos y menú"). Otorga todos al perfil Administrador
--             (pro_id = 1) y el `view` a los demás perfiles no eliminados, como 0025.
-- Depende de: 0025 (grupo Operación, pag_id 300), 0026 (tablas de ventas).
-- Asume:      pag_id 303 y per_id 500-505 libres. Coinciden con
--             server/src/common/constants/permissions.constants.js y server/prisma/seed.js.

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (303, 300, 'Ventas', '/sales/sales', 'PointOfSale', 3, 'item');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (500, 303, 'sales.sales.view', 'Ver ventas'),
  (501, 303, 'sales.sales.create', 'Registrar ventas'),
  (502, 303, 'sales.sales.delete', 'Eliminar borradores de ventas'),
  (503, 303, 'sales.sales.dispatch', 'Despachar ventas'),
  (504, 303, 'sales.sales.cancel', 'Anular ventas'),
  (505, 303, 'sales.sales.export', 'Exportar ventas');

INSERT INTO `tbl_page_permissions` (`pag_id`, `per_id`) VALUES
  (303, 500);

-- Administrador: todos los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT 1, `per_id` FROM `tbl_permissions` WHERE `per_id` BETWEEN 500 AND 505;

-- Demás perfiles no eliminados: solo el de vista.
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT p.`pro_id`, 500
FROM `tbl_profiles` p
WHERE p.`pro_id` <> 1 AND p.`sta_id` <> 3;
