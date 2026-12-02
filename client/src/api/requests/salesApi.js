// Llamadas de /api/sales/sales (docs/specs/SPEC_VENTAS.md). Las transiciones llevan siempre
// Idempotency-Key (WORKFLOW_STANDARD, regla 6).
import httpCliente from 'api/services/httpCliente';
import { idempotencyConfig } from 'utils/idempotency';

const BASE = '/sales/sales';

export const paginationSalesAPI = (params) => httpCliente.post(`${BASE}/pagination_sales`, params);

/** Opciones de los desplegables del listado (DEC-040). */
export const getSaleFilterOptionsAPI = (params) => httpCliente.post(`${BASE}/get_sales_filter_options`, params);

export const exportSalesAPI = (params) => httpCliente.post(`${BASE}/export_sales`, params, { responseType: 'blob', timeout: 120000 });

export const getSaleAPI = (salId) => httpCliente.get(`${BASE}/get_sale`, { params: { salId } });

/** Direcciones de entrega activas del cliente, la principal primero. */
export const getCustomerAddressesAPI = (cusId) => httpCliente.get(`${BASE}/get_customer_addresses`, { params: { cusId } });

/** Producto (con su precio) y sus lotes con existencia en orden FEFO, con el vencimiento a la fecha de la venta. */
export const searchSaleProductsAPI = (search, date) => httpCliente.get(`${BASE}/search_sale_products`, { params: { search, date } });
export const getAvailableLotsAPI = (prdId, date) => httpCliente.get(`${BASE}/get_available_lots`, { params: { prdId, date } });

/** Seriales en existencia de un lote (equipos). */
export const getLotSerialsAPI = (lotId) => httpCliente.get(`${BASE}/get_lot_serials`, { params: { lotId } });

/** Importes de las líneas mientras se digita (los calcula el servidor, DEC-024). */
export const calculateSaleAPI = (lines) => httpCliente.post(`${BASE}/calculate_sale`, { lines });

export const saveSaleAPI = (params, idempotencyKey) => httpCliente.post(`${BASE}/save_sale`, params, idempotencyConfig(idempotencyKey));

export const deleteSaleAPI = (salId) => httpCliente.put(`${BASE}/delete_sale`, { salId });

export const dispatchSaleAPI = (salId, idempotencyKey) => httpCliente.post(`${BASE}/dispatch_sale`, { salId }, idempotencyConfig(idempotencyKey));

export const cancelSaleAPI = ({ salId, trrId, observation }, idempotencyKey) =>
  httpCliente.post(`${BASE}/cancel_sale`, { salId, trrId, observation }, idempotencyConfig(idempotencyKey));

export const getCancelReasonsAPI = () => httpCliente.get(`${BASE}/get_cancel_reasons`);
