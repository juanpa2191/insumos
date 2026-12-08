// Carga de una consulta del tablero: vuelve a pedir al cambiar los parámetros y descarta la respuesta
// de una petición vieja. El error se avisa con un toast; los datos quedan en null.
import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage, showError } from 'services/ToastService';

export default function useDashboardData(fetcher, params, enabled = true) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(enabled);
  const requestId = useRef(0);
  const key = JSON.stringify(params);

  useEffect(() => {
    if (!enabled) return;
    const id = ++requestId.current;
    setLoading(true);
    fetcher(JSON.parse(key))
      .then(({ data: response }) => id === requestId.current && setData(response))
      .catch((err) => {
        if (id !== requestId.current) return;
        setData(null);
        showError(apiErrorMessage(err, 'No se pudieron cargar las cifras.'));
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [fetcher, key, enabled]);

  return { data, loading };
}
