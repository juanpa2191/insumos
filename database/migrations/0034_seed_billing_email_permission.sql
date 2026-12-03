-- 0034_seed_billing_email_permission.sql
-- Qué hace:   siembra el permiso "Enviar cuentas de cobro por correo" en la página Cuentas de cobro
--             (docs/specs/SPEC_NOTIFICACIONES.md, etapa B, y DESGLOSE_CORREO_ETAPA_B.md, ficha B1). Lo
--             otorga al perfil Administrador (pro_id = 1). El envío usa la bandeja de salida de 0033.
-- Depende de: 0032 (página 601), 0033.
-- Asume:      per_id 603 libre. Coincide con server/src/common/constants/permissions.constants.js y
--             server/prisma/seed.js.

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (603, 601, 'billing.documents.sendEmail', 'Enviar cuentas de cobro por correo');

-- Administrador: el permiso nuevo (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`) VALUES (1, 603);
