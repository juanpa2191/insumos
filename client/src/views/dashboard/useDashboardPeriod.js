// Periodo del inicio en la URL (DESGLOSE_TABLERO_TABS, tarea 4): ?from=AAAA-MM-DD&to=AAAA-MM-DD. Lo
// leen el tablero y el botón de fechas del header; sin fechas válidas, los últimos 12 meses. Cambiar el
// periodo conserva la pestaña y cierra el detalle abierto.
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { defaultPeriod } from './dashboardOptions';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** ¿El rango tiene las dos fechas completas y en orden? */
export const isValidPeriod = (period) =>
  Boolean(period?.from && period?.to && DATE.test(period.from) && DATE.test(period.to) && period.from <= period.to);

export default function useDashboardPeriod() {
  const [params, setParams] = useSearchParams();
  const from = params.get('from');
  const to = params.get('to');
  const period = useMemo(() => (isValidPeriod({ from, to }) ? { from, to } : defaultPeriod()), [from, to]);
  const setPeriod = useCallback(
    (next) =>
      setParams((current) => {
        const updated = new URLSearchParams(current);
        updated.set('from', next.from);
        updated.set('to', next.to);
        updated.delete('drill');
        return updated;
      }),
    [setParams]
  );
  return { period, setPeriod };
}
