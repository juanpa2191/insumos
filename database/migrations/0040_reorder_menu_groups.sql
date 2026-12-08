-- 0040_reorder_menu_groups.sql
-- Qué hace:   reordena los grupos del menú: General (1), Operación (20), Cobro (30), Maestros (40), Seguridad (90).
--             Solo cambia pag_order de Maestros (antes 10, quedaba entre General y Operación).
-- Depende de: tbl_pages con el grupo Maestros (0015).
-- Asume:      pag_id 100 es el grupo Maestros.

UPDATE `tbl_pages` SET `pag_order` = 40 WHERE `pag_id` = 100;
