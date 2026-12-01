// Llamadas de /api/partners/customers: las seis del patrón maestro y el reporte. Tipos de documento
// y DIVIPOLA: referencesApi.js.
import httpCliente from 'api/services/httpCliente';
import { createMasterApi } from 'api/services/masterApi';

export const customersApi = createMasterApi('partners/customers', { entity: 'customer', plural: 'customers', idField: 'cusId' });

/** Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado. */
export const getCustomerFilterOptionsAPI = (params) => httpCliente.post('/partners/customers/get_customers_filter_options', params);

/** Reporte (DEC-027): mismo cuerpo que el listado más `format`; responde el archivo. */
export const exportCustomersAPI = (params) =>
  httpCliente.post('/partners/customers/export_customers', params, { responseType: 'blob', timeout: 120000 });
