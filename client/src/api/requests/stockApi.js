// Llamadas de /api/inventory/stock (docs/specs/SPEC_COMPRAS.md, "Inventario"): solo lectura.
import httpCliente from 'api/services/httpCliente';

const BASE = '/inventory/stock';

export const paginationStockAPI = (params) => httpCliente.post(`${BASE}/pagination_stock`, params);

/** Opciones de los desplegables (DEC-040). */
export const getStockFilterOptionsAPI = (params) => httpCliente.post(`${BASE}/get_stock_filter_options`, params);

export const exportStockAPI = (params) => httpCliente.post(`${BASE}/export_stock`, params, { responseType: 'blob', timeout: 120000 });

/** Kardex de un lote. */
export const getLotMovementsAPI = (lotId) => httpCliente.get(`${BASE}/get_lot_movements`, { params: { lotId } });
