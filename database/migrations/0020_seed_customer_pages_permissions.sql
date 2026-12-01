-- 0020_seed_customer_pages_permissions.sql
-- Qué hace:   siembra la página y los permisos de clientes (área partners, dentro del grupo
--             "Maestros" del menú). Otorga todos al perfil Administrador (pro_id = 1) y el `view` a
--             los demás perfiles no eliminados, como 0015.
-- Depende de: 0015_seed_catalog_pages_permissions.sql (grupo 100).
-- Asume:      pag_id 200 y per_id 200-205 libres. Coinciden con
--             server/src/common/constants/permissions.constants.js y server/prisma/seed.js.
--             Rango del área partners: 200-299 (proveedores, 210-215).

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (200, 100, 'Clientes', '/partners/customers', 'Storefront', 8, 'item');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (200, 200, 'partners.customers.view', 'Ver clientes'),
  (201, 200, 'partners.customers.create', 'Crear clientes'),
  (202, 200, 'partners.customers.edit', 'Editar clientes'),
  (203, 200, 'partners.customers.delete', 'Eliminar clientes'),
  (204, 200, 'partners.customers.changeStatus', 'Activar o desactivar clientes'),
  (205, 200, 'partners.customers.export', 'Exportar clientes');

INSERT INTO `tbl_page_permissions` (`pag_id`, `per_id`) VALUES
  (200, 200);

-- Administrador: todos los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT 1, `per_id` FROM `tbl_permissions` WHERE `per_id` BETWEEN 200 AND 205;

-- Demás perfiles no eliminados: solo el de vista.
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT p.`pro_id`, 200
FROM `tbl_profiles` p
WHERE p.`pro_id` <> 1 AND p.`sta_id` <> 3;
