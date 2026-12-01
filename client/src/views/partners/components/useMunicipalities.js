// Municipios por departamento para los formularios de terceros (MunicipalityFields.jsx).
import { useCallback, useRef, useState } from 'react';
import { getMunicipalitiesAPI } from 'api/requests/referencesApi';
import { apiErrorMessage, showError } from 'services/ToastService';

/** Municipios por departamento, pedidos una sola vez. */
export default function useMunicipalities() {
  const [byDepartment, setByDepartment] = useState({});
  const requested = useRef(new Set());

  const load = useCallback(async (depId) => {
    const id = Number(depId);
    if (!id || requested.current.has(id)) return;
    requested.current.add(id);
    try {
      const { data } = await getMunicipalitiesAPI(id);
      setByDepartment((current) => ({ ...current, [id]: data }));
    } catch (err) {
      requested.current.delete(id);
      showError(apiErrorMessage(err, 'No se pudieron cargar los municipios.'));
    }
  }, []);

  /** Carga varios departamentos a la vez (al abrir un registro existente). */
  const preload = useCallback((depIds) => Promise.all([...new Set(depIds.filter(Boolean))].map(load)), [load]);

  const reset = useCallback(() => {
    requested.current = new Set();
    setByDepartment({});
  }, []);

  const of = useCallback((depId) => byDepartment[Number(depId)] ?? [], [byDepartment]);

  return { of, load, preload, reset };
}
