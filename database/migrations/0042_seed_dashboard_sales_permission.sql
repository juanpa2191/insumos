-- 0042_seed_dashboard_sales_permission.sql
-- Qué hace:   siembra el permiso "Ver indicadores de ventas" en la página Inicio
--             (docs/specs/SPEC_TABLERO.md, decisión 6). Lo otorga al perfil Administrador (pro_id = 1).
--             El tablero es una consulta: ninguna tabla cambia.
-- Depende de: 0041.
-- Asume:      per_id 4 libre. Coincide con server/src/common/constants/permissions.constants.js y
--             server/prisma/seed.js.

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (4, 2, 'app.dashboard.sales', 'Ver indicadores de ventas');

-- Administrador: el permiso nuevo (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`) VALUES (1, 4);
