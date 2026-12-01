// Llamadas de /api/partners/suppliers: las seis del patrón maestro y el reporte. Tipos de documento
// y DIVIPOLA: referencesApi.js.
import httpCliente from 'api/services/httpCliente';
import { createMasterApi } from 'api/services/masterApi';

export const suppliersApi = createMasterApi('partners/suppliers', { entity: 'supplier', plural: 'suppliers', idField: 'supId' });

/** Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado. */
export const getSupplierFilterOptionsAPI = (params) => httpCliente.post('/partners/suppliers/get_suppliers_filter_options', params);

/** Reporte (DEC-027): mismo cuerpo que el listado más `format`; responde el archivo. */
export const exportSuppliersAPI = (params) =>
  httpCliente.post('/partners/suppliers/export_suppliers', params, { responseType: 'blob', timeout: 120000 });
