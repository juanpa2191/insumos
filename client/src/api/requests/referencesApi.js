// Catálogos de semilla de terceros (/api/partners/references): tipos de documento y DIVIPOLA. Los usan
// las pantallas de clientes y de proveedores.
import httpCliente from 'api/services/httpCliente';

export const getDocumentTypesAPI = () => httpCliente.get('/partners/references/get_document_types');

export const getDepartmentsAPI = () => httpCliente.get('/partners/references/get_departments');

export const getMunicipalitiesAPI = (depId) => httpCliente.get('/partners/references/get_municipalities', { params: { depId } });
