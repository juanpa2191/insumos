-- 0030_seed_price_history_permission.sql
-- Qué hace:   siembra el permiso "Ver historial de precios" en la página Productos
--             (docs/specs/SPEC_HISTORIAL_PRECIOS.md, "Permiso"). Lo otorga al perfil Administrador
--             (pro_id = 1). El historial es una consulta: ninguna tabla cambia.
-- Depende de: 0029.
-- Asume:      per_id 107 libre. Coincide con server/src/common/constants/permissions.constants.js y
--             server/prisma/seed.js.

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (107, 101, 'admin.products.priceHistory', 'Ver historial de precios');

-- Administrador: el permiso nuevo (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`) VALUES (1, 107);
