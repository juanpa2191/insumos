// Llamadas de /api/admin/products: las seis del patrón maestro más los tipos y el reporte.
import httpCliente from 'api/services/httpCliente';
import { createMasterApi } from 'api/services/masterApi';

export const productsApi = createMasterApi('admin/products', { entity: 'product', plural: 'products', idField: 'prdId' });

export const getProductTypesAPI = () => httpCliente.get('/admin/products/get_product_types');

/** Opciones de los desplegables del listado (DEC-040): mismo cuerpo que el listado. */
export const getProductFilterOptionsAPI = (params) => httpCliente.post('/admin/products/get_products_filter_options', params);

/** Reporte (DEC-027): mismo cuerpo que el listado más `format`; responde el archivo. */
export const exportProductsAPI = (params) => httpCliente.post('/admin/products/export_products', params, { responseType: 'blob', timeout: 120000 });

/** Selector con búsqueda por código, nombre o código de barras, con lo que una línea de compra necesita. */
export const searchProductsAPI = (search, includeId) => httpCliente.get('/admin/products/get_products_select', { params: { search, includeId } });

/** Producto dueño de un código leído (pistola o cámara), con lote y vencimiento si es GS1. */
export const getProductByBarcodeAPI = (code) => httpCliente.get('/admin/products/get_product_by_barcode', { params: { code } });

/** Asigna un código leído a un producto (permiso de editar productos). */
export const addProductBarcodeAPI = (prdId, code) => httpCliente.post('/admin/products/add_product_barcode', { prdId, code });

/** Proveedores del producto con su último costo. */
/** Vista previa del precio de venta y el porcentaje de ganancia: { cost, percent } o { cost, price } (SPEC_PRECIO_GANANCIA). */
export const calculateSalePriceAPI = (body) => httpCliente.post('/admin/products/calculate_sale_price', body);

export const getProductSuppliersAPI = (prdId) => httpCliente.get('/admin/products/get_product_suppliers', { params: { prdId } });

/** Historial de precios de un producto: compras confirmadas y cambios del precio de venta (SPEC_HISTORIAL_PRECIOS). */
export const getPriceHistoryAPI = (prdId) => httpCliente.get('/admin/products/get_price_history', { params: { prdId } });

/** Productos comprados con su último costo y la variación frente a la compra anterior (inicio). */
export const paginationPriceChangesAPI = (params) => httpCliente.post('/admin/products/pagination_price_changes', params);
