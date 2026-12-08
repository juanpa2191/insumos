// Camino del drill-down de ventas en la URL (SPEC_TABLERO, decisión 10): ?drill=month:2026-11|product:35:Jeringa.
// Lo leen y lo cambian el tablero de ventas y las tarjetas que abren las ventas de un producto o cliente.
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { parseDrill, stringifyDrill } from './dashboardOptions';

export default function useDrillPath() {
  const [params, setParams] = useSearchParams();
  const steps = useMemo(() => parseDrill(params.get('drill')), [params]);
  const navigate = useCallback(
    (next) =>
      setParams((current) => {
        const updated = new URLSearchParams(current);
        if (next.length) updated.set('drill', stringifyDrill(next));
        else updated.delete('drill');
        return updated;
      }),
    [setParams]
  );
  /** Abre el detalle desde un paso (o varios), empezando el camino de nuevo. */
  const openStep = useCallback((step) => navigate(Array.isArray(step) ? step : [step]), [navigate]);
  return { steps, navigate, openStep };
}
