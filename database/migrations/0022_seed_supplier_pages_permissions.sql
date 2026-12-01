-- 0022_seed_supplier_pages_permissions.sql
-- Qué hace:   siembra la página y los permisos de proveedores (área partners, dentro del grupo
--             "Maestros" del menú). Otorga todos al perfil Administrador (pro_id = 1) y el `view` a
--             los demás perfiles no eliminados, como 0020.
-- Depende de: 0015_seed_catalog_pages_permissions.sql (grupo 100).
-- Asume:      pag_id 201 y per_id 210-215 libres. Coinciden con
--             server/src/common/constants/permissions.constants.js y server/prisma/seed.js.

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (201, 100, 'Proveedores', '/partners/suppliers', 'LocalShipping', 9, 'item');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (210, 201, 'partners.suppliers.view', 'Ver proveedores'),
  (211, 201, 'partners.suppliers.create', 'Crear proveedores'),
  (212, 201, 'partners.suppliers.edit', 'Editar proveedores'),
  (213, 201, 'partners.suppliers.delete', 'Eliminar proveedores'),
  (214, 201, 'partners.suppliers.changeStatus', 'Activar o desactivar proveedores'),
  (215, 201, 'partners.suppliers.export', 'Exportar proveedores');

INSERT INTO `tbl_page_permissions` (`pag_id`, `per_id`) VALUES
  (201, 210);

-- Administrador: todos los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT 1, `per_id` FROM `tbl_permissions` WHERE `per_id` BETWEEN 210 AND 215;

-- Demás perfiles no eliminados: solo el de vista.
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT p.`pro_id`, 210
FROM `tbl_profiles` p
WHERE p.`pro_id` <> 1 AND p.`sta_id` <> 3;
