// Llamadas de /api/partners/customers: las seis del patrón maestro, los selectores de semilla
// (tipos de documento, departamentos, municipios) y el reporte.
import httpCliente from 'api/services/httpCliente';
import { createMasterApi } from 'api/services/masterApi';

export const customersApi = createMasterApi('partners/customers', { entity: 'customer', plural: 'customers', idField: 'cusId' });

export const getDocumentTypesAPI = () => httpCliente.get('/partners/customers/get_document_types');

export const getDepartmentsAPI = () => httpCliente.get('/partners/customers/get_departments');

export const getMunicipalitiesAPI = (depId) => httpCliente.get('/partners/customers/get_municipalities', { params: { depId } });

/** Reporte (DEC-027): mismo cuerpo que el listado más `format`; responde el archivo. */
export const exportCustomersAPI = (params) =>
  httpCliente.post('/partners/customers/export_customers', params, { responseType: 'blob', timeout: 120000 });
