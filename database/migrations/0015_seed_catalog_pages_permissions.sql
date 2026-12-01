-- 0015_seed_catalog_pages_permissions.sql
-- Qué hace:   siembra las páginas y los permisos del catálogo de productos, de los seis catálogos
--             simples (área admin, grupo "Maestros") y de los parámetros generales (app.settings).
--             Otorga todos al perfil Administrador (pro_id = 1) y los `view` a los demás perfiles
--             existentes, como hace server/prisma/seed.js con un permiso de vista nuevo.
-- Depende de: 0002_seed_pages_permissions.sql, 0003_seed_admin_profile.sql.
-- Asume:      los pag_id y per_id de este archivo están libres. Coinciden con
--             server/src/common/constants/permissions.constants.js y server/prisma/seed.js.
--             Rangos: app 1-9; dominio desde 100 (productos 100-105, catálogos de 110 en 110).

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (3, 1, 'Parámetros', '/app/settings', 'Settings', 2, 'item'),
  (100, NULL, 'Maestros', NULL, NULL, 10, 'group'),
  (101, 100, 'Productos', '/admin/products', 'Inventory2', 1, 'item'),
  (102, 100, 'Categorías', '/admin/categories', 'Category', 2, 'item'),
  (103, 100, 'Marcas', '/admin/brands', 'LocalOffer', 3, 'item'),
  (104, 100, 'Laboratorios', '/admin/laboratories', 'Science', 4, 'item'),
  (105, 100, 'Presentaciones', '/admin/presentations', 'ViewInAr', 5, 'item'),
  (106, 100, 'Formas farmacéuticas', '/admin/pharmaceuticalForms', 'Medication', 6, 'item'),
  (107, 100, 'Vías de administración', '/admin/administrationRoutes', 'Route', 7, 'item');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (2, 3, 'app.settings.view', 'Ver parámetros'),
  (3, 3, 'app.settings.edit', 'Editar parámetros'),
  (100, 101, 'admin.products.view', 'Ver productos'),
  (101, 101, 'admin.products.create', 'Crear productos'),
  (102, 101, 'admin.products.edit', 'Editar productos'),
  (103, 101, 'admin.products.delete', 'Eliminar productos'),
  (104, 101, 'admin.products.changeStatus', 'Activar o desactivar productos'),
  (105, 101, 'admin.products.export', 'Exportar productos'),
  (110, 102, 'admin.categories.view', 'Ver categorías'),
  (111, 102, 'admin.categories.create', 'Crear categorías'),
  (112, 102, 'admin.categories.edit', 'Editar categorías'),
  (113, 102, 'admin.categories.delete', 'Eliminar categorías'),
  (114, 102, 'admin.categories.changeStatus', 'Activar o desactivar categorías'),
  (120, 103, 'admin.brands.view', 'Ver marcas'),
  (121, 103, 'admin.brands.create', 'Crear marcas'),
  (122, 103, 'admin.brands.edit', 'Editar marcas'),
  (123, 103, 'admin.brands.delete', 'Eliminar marcas'),
  (124, 103, 'admin.brands.changeStatus', 'Activar o desactivar marcas'),
  (130, 104, 'admin.laboratories.view', 'Ver laboratorios'),
  (131, 104, 'admin.laboratories.create', 'Crear laboratorios'),
  (132, 104, 'admin.laboratories.edit', 'Editar laboratorios'),
  (133, 104, 'admin.laboratories.delete', 'Eliminar laboratorios'),
  (134, 104, 'admin.laboratories.changeStatus', 'Activar o desactivar laboratorios'),
  (140, 105, 'admin.presentations.view', 'Ver presentaciones'),
  (141, 105, 'admin.presentations.create', 'Crear presentaciones'),
  (142, 105, 'admin.presentations.edit', 'Editar presentaciones'),
  (143, 105, 'admin.presentations.delete', 'Eliminar presentaciones'),
  (144, 105, 'admin.presentations.changeStatus', 'Activar o desactivar presentaciones'),
  (150, 106, 'admin.pharmaceuticalForms.view', 'Ver formas farmacéuticas'),
  (151, 106, 'admin.pharmaceuticalForms.create', 'Crear formas farmacéuticas'),
  (152, 106, 'admin.pharmaceuticalForms.edit', 'Editar formas farmacéuticas'),
  (153, 106, 'admin.pharmaceuticalForms.delete', 'Eliminar formas farmacéuticas'),
  (154, 106, 'admin.pharmaceuticalForms.changeStatus', 'Activar o desactivar formas farmacéuticas'),
  (160, 107, 'admin.administrationRoutes.view', 'Ver vías de administración'),
  (161, 107, 'admin.administrationRoutes.create', 'Crear vías de administración'),
  (162, 107, 'admin.administrationRoutes.edit', 'Editar vías de administración'),
  (163, 107, 'admin.administrationRoutes.delete', 'Eliminar vías de administración'),
  (164, 107, 'admin.administrationRoutes.changeStatus', 'Activar o desactivar vías de administración');

INSERT INTO `tbl_page_permissions` (`pag_id`, `per_id`) VALUES
  (3, 2),
  (101, 100),
  (102, 110),
  (103, 120),
  (104, 130),
  (105, 140),
  (106, 150),
  (107, 160);

-- Administrador: todos los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT 1, `per_id` FROM `tbl_permissions` WHERE `per_id` IN (2, 3) OR `per_id` >= 100;

-- Demás perfiles no eliminados: solo los permisos de vista nuevos.
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT p.`pro_id`, x.`per_id`
FROM `tbl_profiles` p
JOIN `tbl_permissions` x ON x.`per_key` LIKE '%.view' AND (x.`per_id` = 2 OR x.`per_id` >= 100)
WHERE p.`pro_id` <> 1 AND p.`sta_id` <> 3;
