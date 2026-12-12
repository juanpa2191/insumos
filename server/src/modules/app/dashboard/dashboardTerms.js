// Reglas puras del tablero de ventas (docs/specs/SPEC_TABLERO.md): periodo, meses, producto del mes y
// forma de la respuesta. Sin Prisma ni BD: las prueba dashboardTerms.test.js sin mocks. Los importes
// llegan de MySQL como Decimal y salen como texto (DEC-024).
import { averageMoney, moneyText, percentText, sharePercent, sumMoney, toMoney, variationPercent } from "../../../common/utils/money.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";

export const METRICS = Object.freeze({ VALUE: "value", UNITS: "units" });
export const DIMENSIONS = Object.freeze({
  PRODUCT: "product",
  CUSTOMER: "customer",
  // Fase 2 (decisiones 13 y 14): grupos de las ventas.
  CATEGORY: "category",
  BRAND: "brand",
  LABORATORY: "laboratory",
  MUNICIPALITY: "municipality",
});
/** Devoluciones por producto, motivo o cliente (decisión 16). */
export const RETURN_DIMENSIONS = Object.freeze({ PRODUCT: "product", REASON: "reason", CUSTOMER: "customer" });
/** Nombre de un grupo sin dato (decisión 13): no tiene drill-down. */
export const NO_GROUP_NAMES = Object.freeze({ brand: "Sin marca", laboratory: "Sin laboratorio" });
/** Periodo máximo: dos años (decisión 5). */
export const MAX_PERIOD_DAYS = 731;
export const RANKING_LIMIT = Object.freeze({ min: 5, max: 20, default: 10 });
export const INACTIVE_DAYS = Object.freeze({ min: 30, max: 365, default: 60 });
/** Productos sin movimiento (decisión 20). */
export const IDLE_DAYS = Object.freeze({ min: 30, max: 365, default: 90 });

/**
 * Tramos de vencimiento de los lotes con existencia (decisión 18), en orden. `maxDays`: días hasta el
 * vencimiento, inclusive; el vencido es antes de hoy.
 */
export const EXPIRY_BUCKETS = Object.freeze([
  Object.freeze({ key: "EXPIRED", label: "Vencido" }),
  Object.freeze({ key: "D30", label: "Vence en 30 días", maxDays: 30 }),
  Object.freeze({ key: "D90", label: "De 31 a 90 días", maxDays: 90 }),
  Object.freeze({ key: "D180", label: "De 91 a 180 días", maxDays: 180 }),
  Object.freeze({ key: "LATER", label: "Más de 180 días" }),
  Object.freeze({ key: "NO_EXPIRY", label: "Sin vencimiento" }),
]);
export const EXPIRY_BUCKET_KEYS = Object.freeze(EXPIRY_BUCKETS.map((bucket) => bucket.key));

export const MESSAGES = Object.freeze({
  reversed: "La fecha final no puede ser anterior a la inicial.",
  tooLong: "El periodo puede ser de hasta 2 años.",
  monthOutside: "El mes está fuera del periodo.",
});

const DAY_MS = 86_400_000;
const toDate = (text) => new Date(`${text}T00:00:00.000Z`);
export const dateText = (date) => (date ? date.toISOString().slice(0, 10) : null);
export const addDays = (text, days) => dateText(new Date(toDate(text).getTime() + days * DAY_MS));
export const daysBetween = (from, to) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY_MS);

/** Primer y último día de un mes AAAA-MM. */
export const monthBounds = (month) => {
  const [year, index] = month.split("-").map((part) => Number.parseInt(part, 10));
  return { from: `${month}-01`, to: dateText(new Date(Date.UTC(year, index, 0))) };
};

/**
 * Periodo de la consulta: valida el rango (decisión 5) y, con `month`, lo recorta a ese mes. Las
 * fechas son AAAA-MM-DD y se comparan como texto.
 */
export const resolvePeriod = ({ from, to, month }) => {
  if (to < from) throw httpError(400, MESSAGES.reversed);
  if (daysBetween(from, to) + 1 > MAX_PERIOD_DAYS) throw httpError(400, MESSAGES.tooLong);
  if (!month) return { from, to };
  const bounds = monthBounds(month);
  const period = { from: bounds.from > from ? bounds.from : from, to: bounds.to < to ? bounds.to : to };
  if (period.to < period.from) throw httpError(400, MESSAGES.monthOutside);
  return period;
};

/** El periodo anterior de igual duración, que termina el día antes de `from`. */
export const previousPeriod = ({ from, to }) => {
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
};

/** Los meses AAAA-MM que toca el periodo, en orden. */
export const monthsBetween = (from, to) => {
  const [startYear, startMonth] = from.slice(0, 7).split("-").map((part) => Number.parseInt(part, 10));
  const last = to.slice(0, 7);
  const months = [];
  for (let offset = 0; ; offset += 1) {
    const date = new Date(Date.UTC(startYear, startMonth - 1 + offset, 1));
    const month = dateText(date).slice(0, 7);
    months.push(month);
    if (month >= last) return months;
  }
};

/** Un entero de MySQL (SUM de enteros llega como Decimal; COUNT, como BigInt). Unidades y conteos, no dinero. */
export const intOf = (raw) => (raw === null || raw === undefined ? 0 : Number.parseInt(String(raw), 10));

/**
 * Cifras de un grupo de líneas netas (decisiones 2 y 4). La fila trae net_value, net_units,
 * sales_count, net_cost (null si ninguna línea tiene costo) y costed_value. Sin `canSeeCost`, la
 * respuesta no trae margen.
 */
export const amountsOf = (row, canSeeCost) => {
  const amounts = { value: moneyText(row?.net_value ?? 0), units: intOf(row?.net_units), salesCount: intOf(row?.sales_count) };
  if (!canSeeCost) return amounts;
  const hasCost = row?.net_cost !== null && row?.net_cost !== undefined;
  const margin = hasCost ? toMoney(row.costed_value ?? 0).minus(toMoney(row.net_cost)) : null;
  return { ...amounts, margin: moneyText(margin), marginPercent: hasCost ? percentText(sharePercent(margin, row.costed_value ?? 0)) : null };
};

/** Indicadores del periodo y del anterior, con el promedio por venta y la variación del valor. */
export const summaryOf = ({ current, previous, currentRow, previousRow, canSeeCost }) => {
  const periodOf = (period, row) => {
    const amounts = amountsOf(row, canSeeCost);
    return { ...period, ...amounts, averageValue: moneyText(averageMoney(amounts.value, amounts.salesCount)) };
  };
  const now = periodOf(current, currentRow);
  const before = periodOf(previous, previousRow);
  return { current: { ...now, variationPercent: percentText(variationPercent(before.value, now.value)) }, previous: before, canSeeCost };
};

/** ¿`a` supera a `b` en la métrica? (valor: Decimal exacto; unidades: entero). */
const metricOf = (row, metric) => (metric === METRICS.UNITS ? intOf(row.net_units) : toMoney(row.net_value ?? 0));
const compareMetric = (a, b, metric) => (metric === METRICS.UNITS ? a - b : a.comparedTo(b));

/**
 * El producto más vendido de cada mes por la métrica (filas: month, prd_id, prd_code, prd_name,
 * net_value, net_units). Empate: el de menor prd_id. Un producto sin venta neta positiva no gana.
 */
export const topProductByMonth = (rows, metric) => {
  const tops = new Map();
  for (const row of rows) {
    const score = metricOf(row, metric);
    if (compareMetric(score, metric === METRICS.UNITS ? 0 : toMoney(0), metric) <= 0) continue;
    const current = tops.get(row.month);
    const wins = !current || compareMetric(score, current.score, metric) > 0 || (compareMetric(score, current.score, metric) === 0 && row.prd_id < current.row.prd_id);
    if (wins) tops.set(row.month, { score, row });
  }
  return new Map(
    [...tops].map(([month, { row }]) => [
      month,
      { prdId: row.prd_id, code: row.prd_code, name: row.prd_name, value: moneyText(row.net_value ?? 0), units: intOf(row.net_units) },
    ])
  );
};

/** Serie mensual completa: todos los meses del periodo, en cero si no hubo ventas. */
export const monthlySeries = ({ months, rows, tops, canSeeCost }) => {
  const byMonth = new Map(rows.map((row) => [row.month, row]));
  return months.map((month) => ({ month, ...amountsOf(byMonth.get(month), canSeeCost), topProduct: tops.get(month) ?? null }));
};

/** Ranking: los primeros, el total del filtro y lo que queda en "otros" (decisión 8). */
export const rankingOf = ({ rows, totalRow, canSeeCost }) => {
  const items = rows.map((row) => ({ id: row.id ?? null, code: row.code ?? null, name: row.name, ...amountsOf(row, canSeeCost) }));
  const totalValue = toMoney(totalRow?.net_value ?? 0);
  const totalUnits = intOf(totalRow?.net_units);
  const shownValue = sumMoney(items.map((item) => item.value));
  const shownUnits = items.reduce((acc, item) => acc + item.units, 0);
  return {
    items,
    total: { value: moneyText(totalValue), units: totalUnits },
    others: { value: moneyText(totalValue.minus(shownValue)), units: totalUnits - shownUnits },
    canSeeCost,
  };
};

/** Los días AAAA-MM-DD del periodo, en orden. */
export const daysOf = (from, to) => Array.from({ length: daysBetween(from, to) + 1 }, (_v, index) => addDays(from, index));

/** Serie diaria completa (DESGLOSE_TABLERO_TABS, tarea 2): todos los días del periodo, en cero si no hubo ventas. */
export const dailySeries = ({ days, rows }) => {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  return days.map((date) => {
    const row = byDay.get(date);
    return { date, salesCount: intOf(row?.sales_count), value: moneyText(row?.net_value ?? 0), units: intOf(row?.net_units) };
  });
};

/** Tendencia de una cifra frente a la del periodo anterior: "up", "down", "same" o "new" (antes en cero). */
export const trendOf = (previous, current) => {
  const before = toMoney(previous ?? 0);
  const now = toMoney(current ?? 0);
  if (before.lessThanOrEqualTo(0)) return now.greaterThan(0) ? "new" : "same";
  const order = now.comparedTo(before);
  if (order > 0) return "up";
  return order < 0 ? "down" : "same";
};

/**
 * Ranking frente al periodo anterior de igual duración: a cada renglón le suma lo que tuvo antes y su
 * tendencia en la métrica, y al total su variación. `previousRows`: id, net_value y net_units del
 * periodo anterior, solo de los renglones mostrados. Un renglón sin id ("Sin marca") no se compara.
 */
export const comparisonOf = ({ ranking, previous, previousRows, previousTotalRow, metric }) => {
  const byId = new Map(previousRows.map((row) => [row.id, row]));
  const pick = (amounts) => (metric === METRICS.UNITS ? amounts.units : amounts.value);
  const items = ranking.items.map((item) => {
    if (item.id === null) return { ...item, previous: null, trend: null };
    const row = byId.get(item.id);
    const before = { value: moneyText(row?.net_value ?? 0), units: intOf(row?.net_units) };
    return { ...item, previous: before, trend: trendOf(pick(before), pick(item)) };
  });
  const before = { value: moneyText(previousTotalRow?.net_value ?? 0), units: intOf(previousTotalRow?.net_units) };
  return {
    ...ranking,
    items,
    previous: { ...previous, ...before },
    variationPercent: percentText(variationPercent(pick(before), pick(ranking.total))),
  };
};

/** Tramo de vencimiento de un lote (AAAA-MM-DD o null) frente a hoy. */
export const expiryBucket = (expiry, today) => {
  if (!expiry) return "NO_EXPIRY";
  if (expiry < today) return "EXPIRED";
  const days = daysBetween(today, expiry);
  return EXPIRY_BUCKETS.find((bucket) => bucket.maxDays !== undefined && days <= bucket.maxDays)?.key ?? "LATER";
};

/** Valor de la existencia de un lote: costo × cantidad, o null sin costo (decisión 17). */
export const lotValue = (unitCost, quantity) => (unitCost === null || unitCost === undefined ? null : toMoney(toMoney(unitCost).times(quantity)));

/** Días desde la última venta hasta hoy (AAAA-MM-DD). */
export const daysSince = (lastDate, today) => (lastDate ? daysBetween(lastDate, today) : null);
