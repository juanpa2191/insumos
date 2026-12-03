-- 0037_create_stock_alerts.sql
-- Qué hace:   avisos automáticos de inventario (docs/specs/SPEC_NOTIFICACIONES.md, etapa E, y
--             DESGLOSE_NOTIFICACIONES_ETAPA_E.md, ficha E1):
--             - tbl_products.prd_min_stock: existencia mínima del producto, entera (como la existencia);
--               NULL = sin aviso de existencia baja.
--             - tbl_inventory_lots.lot_expiring_notified_at / lot_expired_notified_at: cuándo avisó el
--               job lotExpiry que el lote entró en "por vencer" y que venció. Un lote avisa una vez por etapa.
-- Depende de: 0011 (productos), 0024 (lotes).
-- Asume:      las columnas no existen.

ALTER TABLE `tbl_products`
  ADD COLUMN `prd_min_stock` int DEFAULT NULL AFTER `prd_cold_chain`,
  ADD CONSTRAINT `ck_products_min_stock` CHECK (`prd_min_stock` IS NULL OR `prd_min_stock` >= 0);

ALTER TABLE `tbl_inventory_lots`
  ADD COLUMN `lot_expiring_notified_at` datetime DEFAULT NULL AFTER `lot_expiry_date`,
  ADD COLUMN `lot_expired_notified_at` datetime DEFAULT NULL AFTER `lot_expiring_notified_at`;
