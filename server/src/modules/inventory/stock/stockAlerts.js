// Avisos automáticos del inventario (docs/specs/SPEC_NOTIFICACIONES.md, etapa E;
// DESGLOSE_NOTIFICACIONES_ETAPA_E.md). Dos fuentes:
//
// - Existencia baja: la operación que saca unidades (despachar una venta, anular una compra) llama a
//   notifyLowStockCrossings DENTRO de su transacción, con los productos ya bloqueados; publica las filas
//   después del commit (E2). Avisa solo al cruzar el mínimo hacia abajo: antes > mínimo, después <= mínimo.
// - Vencimientos: el job lotExpiry (runLotExpiryAlerts) avisa una vez por lote y etapa con un resumen (E6–E8).
//
// Destinatarios: usuarios activos con inventory.stock.view (E10).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { SETTINGS } from "../../../common/constants/settings.constants.js";
import { createNotifications, findUsersWithPermission, NOTIFICATION_TYPES, publishNotifications } from "../../../common/services/notification.service.js";
import { withTransaction } from "../../../common/services/transaction.service.js";
import { getSettingValue } from "../../app/settings/settings.service.js";
import { addMonthsText } from "./stock.service.js";
import { stockByLot, stockByProduct } from "./stockLedger.js";

export const STOCK_ALERT_PERMISSION = PERMISSIONS.inventory.stock.view;
/** Líneas de lote que lleva un resumen de vencimientos; el resto se cuenta ("y N más."). */
export const SUMMARY_LINES = 10;

const STOCK_PATH = "/inventory/stock";
export const ALERT_LINKS = Object.freeze({
  expiring: `${STOCK_PATH}?expiry=EXPIRING`,
  expired: `${STOCK_PATH}?expiry=EXPIRED`,
  lowStock: (code) => `${STOCK_PATH}?level=LOW&product=${encodeURIComponent(code)}`,
});

export const CONFLICT_MESSAGE = "Otra corrida del aviso de vencimientos marcó los mismos lotes; no se repite el aviso.";

const dateText = (value) => (value ? value.toISOString().slice(0, 10) : null);

/** Suma por producto lo que sale: [{ prdId, quantity }] → Map prd_id → unidades. */
export const removedByProduct = (items) => {
  const map = new Map();
  for (const { prdId, quantity } of items) {
    if (prdId && quantity > 0) map.set(prdId, (map.get(prdId) ?? 0) + quantity);
  }
  return map;
};

/** Productos con mínimo cuya existencia total cruzó el mínimo hacia abajo con lo que acaba de salir. */
export const lowStockCrossings = async (tx, removed) => {
  const ids = [...removed.keys()];
  if (!ids.length) return [];
  const products = await tx.tbl_products.findMany({
    where: { prd_id: { in: ids }, prd_min_stock: { not: null } },
    select: { prd_id: true, prd_code: true, prd_name: true, prd_min_stock: true },
  });
  const withMinimum = products.filter((p) => Number.isInteger(p.prd_min_stock));
  if (!withMinimum.length) return [];
  const after = await stockByProduct(tx, withMinimum.map((p) => p.prd_id));
  return withMinimum
    .map((product) => {
      const now = after.get(product.prd_id) ?? 0;
      return { ...product, before: now + removed.get(product.prd_id), after: now };
    })
    .filter((p) => p.before > p.prd_min_stock && p.after <= p.prd_min_stock);
};

/**
 * Crea, en el tx de la operación, un aviso LOW_STOCK por producto que cruzó y por destinatario.
 * @param removed Map prd_id → unidades que salieron (removedByProduct).
 * @returns las filas creadas: el llamador hace publishNotifications(filas) después del commit.
 */
export const notifyLowStockCrossings = async (tx, removed) => {
  const crossed = await lowStockCrossings(tx, removed);
  if (!crossed.length) return [];
  const recipients = await findUsersWithPermission(STOCK_ALERT_PERMISSION);
  return createNotifications(
    tx,
    crossed.flatMap((product) =>
      recipients.map((useId) => ({
        useId,
        type: NOTIFICATION_TYPES.LOW_STOCK,
        title: `Existencia baja: ${product.prd_code}`,
        body: `${product.prd_name}: quedan ${product.after} en existencia; el mínimo es ${product.prd_min_stock}.`,
        link: ALERT_LINKS.lowStock(product.prd_code),
      }))
    )
  );
};

const lotLine = (lot) =>
  `${lot.tbl_products.prd_code} · lote ${lot.lot_number ?? "sin lote"} · vence ${dateText(lot.lot_expiry_date)} · existencia ${lot.quantity}`;

/** Texto del resumen: hasta SUMMARY_LINES lotes, uno por línea, y "y N más." */
export const summaryBody = (lots) => {
  const lines = lots.slice(0, SUMMARY_LINES).map(lotLine);
  if (lots.length > SUMMARY_LINES) lines.push(`y ${lots.length - SUMMARY_LINES} más.`);
  return lines.join("\n");
};

export const expiringTitle = (n) => `${n} ${n === 1 ? "lote entró" : "lotes entraron"} en aviso de vencimiento`;
export const expiredTitle = (n) => `${n} ${n === 1 ? "lote venció" : "lotes vencieron"} con existencia`;

const markLots = async (tx, ids, field, at) => {
  if (!ids.length) return;
  const { count } = await tx.tbl_inventory_lots.updateMany({ where: { lot_id: { in: ids }, [field]: null }, data: { [field]: at } });
  if (count !== ids.length) throw new Error(CONFLICT_MESSAGE);
};

/**
 * Job lotExpiry. Lotes con existencia que entraron en el umbral del parámetro "Meses de aviso antes del
 * vencimiento" o ya vencieron, y que no avisaron esa etapa. Un lote vencido marca también "por vencer"
 * (E6). Un lote sin existencia no se marca: si después recibe unidades, avisa.
 */
export const runLotExpiryAlerts = async ({ now = new Date() } = {}) => {
  const today = now.toISOString().slice(0, 10);
  const months = Number.parseInt(await getSettingValue(SETTINGS.EXPIRY_WARNING_MONTHS.key), 10);
  const warningLimit = new Date(`${addMonthsText(today, months)}T00:00:00.000Z`);
  const recipients = await findUsersWithPermission(STOCK_ALERT_PERMISSION);

  const result = await withTransaction(async (tx) => {
    const candidates = await tx.tbl_inventory_lots.findMany({
      where: { lot_expiry_date: { not: null, lte: warningLimit }, OR: [{ lot_expiring_notified_at: null }, { lot_expired_notified_at: null }] },
      orderBy: [{ lot_expiry_date: "asc" }, { lot_id: "asc" }],
      select: {
        lot_id: true,
        lot_number: true,
        lot_expiry_date: true,
        lot_expiring_notified_at: true,
        lot_expired_notified_at: true,
        tbl_products: { select: { prd_code: true } },
      },
    });
    const stock = await stockByLot(tx, candidates.map((lot) => lot.lot_id));
    const withStock = candidates.map((lot) => ({ ...lot, quantity: stock.get(lot.lot_id) ?? 0 })).filter((lot) => lot.quantity > 0);
    const isExpired = (lot) => dateText(lot.lot_expiry_date) < today;
    const expired = withStock.filter((lot) => isExpired(lot) && !lot.lot_expired_notified_at);
    const expiring = withStock.filter((lot) => !isExpired(lot) && !lot.lot_expiring_notified_at);

    await markLots(tx, expired.map((lot) => lot.lot_id), "lot_expired_notified_at", now);
    // Un vencido que nunca avisó "por vencer" queda marcado en las dos etapas, sin aviso de la primera.
    await markLots(tx, expired.filter((lot) => !lot.lot_expiring_notified_at).map((lot) => lot.lot_id), "lot_expiring_notified_at", now);
    await markLots(tx, expiring.map((lot) => lot.lot_id), "lot_expiring_notified_at", now);

    const items = [];
    for (const useId of recipients) {
      if (expiring.length) {
        items.push({ useId, type: NOTIFICATION_TYPES.LOT_EXPIRING, title: expiringTitle(expiring.length), body: summaryBody(expiring), link: ALERT_LINKS.expiring });
      }
      if (expired.length) {
        items.push({ useId, type: NOTIFICATION_TYPES.LOT_EXPIRED, title: expiredTitle(expired.length), body: summaryBody(expired), link: ALERT_LINKS.expired });
      }
    }
    const rows = items.length ? await createNotifications(tx, items) : [];
    return { rows, expiring: expiring.length, expired: expired.length };
  });

  publishNotifications(result.rows);
  return { expiring: result.expiring, expired: result.expired, notifications: result.rows.length };
};
