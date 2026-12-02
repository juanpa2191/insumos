-- 0029_seed_price_permission.sql
-- Qué hace:   siembra el permiso "Cambiar precio de venta y ganancia" en la página Productos
--             (docs/specs/SPEC_PRECIO_GANANCIA.md, "Permiso"). Lo otorga al perfil Administrador
--             (pro_id = 1).
-- Depende de: 0028.
-- Asume:      per_id 106 libre. Coincide con server/src/common/constants/permissions.constants.js y
--             server/prisma/seed.js.

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (106, 101, 'admin.products.editPrice', 'Cambiar precio de venta y ganancia');

-- Administrador: el permiso nuevo (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`) VALUES (1, 106);
