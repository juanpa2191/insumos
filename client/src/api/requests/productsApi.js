// Llamadas de /api/admin/products: las seis del patrón maestro más los tipos y el reporte.
import httpCliente from 'api/services/httpCliente';
import { createMasterApi } from 'api/services/masterApi';

export const productsApi = createMasterApi('admin/products', { entity: 'product', plural: 'products', idField: 'prdId' });

export const getProductTypesAPI = () => httpCliente.get('/admin/products/get_product_types');

/** Reporte (DEC-027): mismo cuerpo que el listado más `format`; responde el archivo. */
export const exportProductsAPI = (params) => httpCliente.post('/admin/products/export_products', params, { responseType: 'blob', timeout: 120000 });
