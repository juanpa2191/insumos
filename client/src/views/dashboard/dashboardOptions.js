// Opciones del tablero de ventas (docs/specs/SPEC_TABLERO.md): métricas, periodo por defecto, nombres
// de los meses y el camino del drill-down (decisión 10). Sin selector de métrica desde la fase 3
// (DESGLOSE_TABLERO_TABS): el inicio mide por valor; Inventario, el más vendido por unidades.
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';

export const METRICS = Object.freeze({ VALUE: 'value', UNITS: 'units' });

const pad = (n) => String(n).padStart(2, '0');
export const localDateText = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Últimos 12 meses: del primer día del mes de hace 11 meses a hoy (decisión 5). */
export const defaultPeriod = (today = new Date()) => ({
  from: localDateText(new Date(today.getFullYear(), today.getMonth() - 11, 1)),
  to: localDateText(today)
});

/** "2026-11" → "nov 2026" (corto) o "noviembre 2026". */
export const fMonth = (month, long = false) => {
  if (!month) return '';
  const [year, index] = month.split('-').map(Number);
  return format(new Date(year, index - 1, 1), long ? 'MMMM yyyy' : 'MMM yyyy', { locale: es });
};

/** Cifra de un renglón según la métrica, como texto para mostrar. */
export const fMetric = (item, metric) => (metric === METRICS.UNITS ? `${item.units.toLocaleString('es-CO')} und.` : fMoneyText(item.value));

/**
 * Largo de la barra: el texto del importe como número solo para la geometría del gráfico; lo que se
 * lee (etiquetas, tooltip, listas) sale siempre del texto con fMoneyText (decisión 11, DEC-024).
 */
export const barLength = (item, metric) => (metric === METRICS.UNITS ? item.units : Number(item.value));

/** Eje: importe abreviado ("$1,2 M"). Solo el eje; las cifras completas van en el tooltip y la lista. */
export const fAxisMoney = (length) =>
  `$${new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(length)}`;

/** Grupos de las ventas (fase 2, decisiones 13–15): el paso del camino y el filtro que deja. */
export const GROUPS = Object.freeze({
  category: { label: 'Categoría', filter: 'catId', fallback: 'Categoría' },
  brand: { label: 'Marca', filter: 'braId', fallback: 'Marca' },
  laboratory: { label: 'Laboratorio', filter: 'labId', fallback: 'Laboratorio' },
  municipality: { label: 'Municipio', filter: 'munId', fallback: 'Municipio' }
});
export const GROUP_OPTIONS = Object.entries(GROUPS).map(([value, group]) => ({ value, label: group.label }));

// — Camino del drill-down en la URL: "month:2026-11|product:35:Jeringa|customer:7:Clínica". Un día
// ("day:2026-12-02", desde las líneas por día de la pestaña General) recorta el periodo a ese día. —

const SEP = '|';

/** Pasos del camino: [{ type, id, label }]. */
export const parseDrill = (text) =>
  (text || '')
    .split(SEP)
    .filter(Boolean)
    .map((part) => {
      const [type, id, ...label] = part.split(':');
      return { type, id, label: label.join(':') ? decodeURIComponent(label.join(':')) : '' };
    })
    .filter((step) => (['month', 'day', 'product', 'customer'].includes(step.type) || GROUPS[step.type]) && step.id);

export const stringifyDrill = (steps) =>
  steps.map((s) => [s.type, s.id, ...(s.label ? [encodeURIComponent(s.label)] : [])].join(':')).join(SEP);

/** Filtros que deja el camino, solo los que hay: { month, day, prdId, cusId, catId, braId, labId, munId }. */
export const drillFilters = (steps) => {
  const filters = {};
  for (const step of steps) {
    if (step.type === 'month') filters.month = step.id;
    else if (step.type === 'day') filters.day = step.id;
    else if (step.type === 'product') filters.prdId = step.id;
    else if (step.type === 'customer') filters.cusId = step.id;
    else if (GROUPS[step.type]) filters[GROUPS[step.type].filter] = step.id;
  }
  return filters;
};

const hasGroup = (filters) => Object.values(GROUPS).some((group) => filters[group.filter]);

/**
 * Qué se ve en el nivel actual (decisiones 10 y 15): sin mes ni grupo → la serie mensual; si no, lo
 * que falte entre producto y cliente; con los dos → las ventas.
 */
export const drillView = (steps) => {
  const filters = drillFilters(steps);
  const { month, day, prdId, cusId } = filters;
  if (!month && !day && !hasGroup(filters)) return 'monthly';
  if (!prdId) return 'products';
  if (!cusId) return 'customers';
  return 'sales';
};

const STEP_FALLBACKS = { product: 'Producto', customer: 'Cliente' };

export const stepLabel = (step) => {
  if (step.type === 'month') return fMonth(step.id, true);
  if (step.type === 'day') return fDateOnly(step.id);
  if (step.label) return step.label;
  return [STEP_FALLBACKS[step.type] ?? GROUPS[step.type]?.fallback, step.id].join(' ');
};
