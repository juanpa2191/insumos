-- 0032_seed_billing_pages_settings.sql
-- Qué hace:   siembra el cobro, etapa 1 (docs/specs/DESGLOSE_COBRO_ETAPA1.md):
--             - grupo "Cobro" (pag_id 600) y la página "Cuentas de cobro" (601).
--             - permisos 600-602: ver, emitir y anular cuentas de cobro. Todos al Administrador; ver,
--               a los demás perfiles no eliminados (como ventas).
--             - parámetros 2-17: datos de la empresa para la cuenta de cobro, precargados con la
--               cuenta de cobro de muestra N. 6324 (decisión U2), el plazo de pago (7 días) y el primer
--               número de cuenta de cobro del sistema (6325, decisión U3).
-- Depende de: 0031.
-- Asume:      pag_id 600-601, per_id 600-602 y set_id 2-17 libres. Coinciden con
--             server/src/common/constants/permissions.constants.js, settings.constants.js y
--             server/prisma/seed.js.

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (600, NULL, 'Cobro', NULL, NULL, 30, 'group');

INSERT INTO `tbl_pages` (`pag_id`, `pag_parent`, `pag_name`, `pag_url`, `pag_icon`, `pag_order`, `pag_type`) VALUES
  (601, 600, 'Cuentas de cobro', '/billing/documents', 'ReceiptLong', 1, 'item');

INSERT INTO `tbl_permissions` (`per_id`, `pag_id`, `per_key`, `per_name`) VALUES
  (600, 601, 'billing.documents.view', 'Ver cuentas de cobro'),
  (601, 601, 'billing.documents.issue', 'Emitir cuentas de cobro'),
  (602, 601, 'billing.documents.cancel', 'Anular cuentas de cobro');

INSERT INTO `tbl_page_permissions` (`pag_id`, `per_id`) VALUES
  (601, 600);

-- Administrador: todos los permisos nuevos (ADR-0003, decisión 8).
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT 1, `per_id` FROM `tbl_permissions` WHERE `per_id` BETWEEN 600 AND 602;

-- Demás perfiles no eliminados: solo el de vista.
INSERT INTO `tbl_profile_permissions` (`pro_id`, `per_id`)
SELECT p.`pro_id`, 600
FROM `tbl_profiles` p
WHERE p.`pro_id` <> 1 AND p.`sta_id` <> 3;

INSERT INTO `tbl_settings` (`set_id`, `set_key`, `set_name`, `set_value`) VALUES
  (2, 'COMPANY_ISSUER_NAME', 'Nombre del emisor', 'LUIS FERNANDO SOLANO A.'),
  (3, 'COMPANY_NIT', 'NIT del emisor', '85.469.217-4'),
  (4, 'COMPANY_PERSON_TYPE', 'Tipo de persona', 'PERSONA NATURAL'),
  (5, 'COMPANY_REGIME', 'Régimen', 'RÉGIMEN SIMPLIFICADO'),
  (6, 'COMPANY_VAT_CONDITION', 'Condición frente al IVA', 'NO DECLARANTE DE IVA'),
  (7, 'COMPANY_TRADE_NAME', 'Nombre comercial', 'INSUMO MÉDICO-HOSPITALARIO'),
  (8, 'COMPANY_DESCRIPTION', 'Descripción de la empresa (encabezado)', 'DISTRIBUIDORA INDEPENDIENTE DEDICADA AL SUMINISTRO DE MEDICAMENTOS E INSUMOS INTRA-HOSPITALARIO CONFIABLES Y SEGUROS PARA LAS INSTITUCIONES DEDICADAS A LA ATENCIÓN EN SALUD HUMANA Y VETERINARIA. PROVEEMOS EQUIPOS Y/O ACCESORIOS BIO-MÉDICOS DE CALIDAD. SE OFRECE ASISTENCIA TÉCNICA EN EL MANTENIMIENTO PREVENTIVO, CORRECTIVO, CALIBRACIÓN Y VALIDACIÓN DE EQUIPOS MÉDICOS'),
  (9, 'COMPANY_ADDRESS', 'Dirección', 'DIAGONAL 79 N. 9-133. MEDELLÍN'),
  (10, 'COMPANY_MOBILE', 'Celular', '304 387 7788'),
  (11, 'COMPANY_PHONE', 'Teléfono', '(604) 5814964'),
  (12, 'COMPANY_EMAIL', 'Correo electrónico', 'solano74.andrade@gmail.com'),
  (13, 'COMPANY_BANK_ACCOUNT', 'Cuenta para pagos por transferencia', 'CUENTA DE AHORRO N. 268-707-405-99 BANCOLOMBIA'),
  (14, 'CHARGE_ACCOUNT_FORMAT', 'Formato de la cuenta de cobro', 'FORMATO N.04.'),
  (15, 'PAYMENT_TERM_DAYS', 'Plazo máximo de pago (días)', '7'),
  (16, 'CHARGE_ACCOUNT_LEGAL_TEXT', 'Observación de la cuenta de cobro', 'INSUMOS, ACCESORIOS Y/O CONSUMIBLES NO TIENEN GARANTÍA O DEVOLUCIÓN DE DINERO. GARANTÍA SOLO SE ACEPTA DEVOLUCIONES SI ES POR DEFECTO DE FÁBRICA. NO SE ACEPTAN RECLAMOS 24 HORAS DESPUÉS DE LA VENTA. UNA VEZ PASADO ESE TIEMPO SE CONSIDERA QUE EL INSUMO Y/O ACCESORIOS SON ACEPTADOS PLENAMENTE POR EL COMPRADOR. PARA EFECTOS DE LA GARANTÍA NO SE ACEPTAN DEVOLUCIONES PAQUETES ABIERTOS O DESTAPADOS O INCOMPLETOS. ASPECTOS LEGALES: ESTA CUENTA DE COBRO SE ASIMILA EN TODOS SUS EFECTOS LEGALES A UNA LETRA DE CAMBIO SEGÚN EL ARTÍCULO 774 DEL CÓDIGO DE COMERCIO. LA DEMORA EN EL PAGO OCASIONARÁ UN INTERÉS MENSUAL DE ACUERDO A LA TASA MÁXIMA LEGAL AUTORIZADA. ESTA CUENTA DE COBRO TIENE EFECTOS LEGALES'),
  (17, 'CHARGE_ACCOUNT_FIRST_NUMBER', 'Primer número de cuenta de cobro', '6325');
