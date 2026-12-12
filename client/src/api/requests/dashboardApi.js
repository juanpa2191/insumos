// Llamadas de /api/app/dashboard (docs/specs/SPEC_TABLERO.md): tablero de ventas, solo lectura.
import httpCliente from 'api/services/httpCliente';

const BASE = '/app/dashboard';

/** Indicadores del periodo frente al anterior. */
export const getSalesSummaryAPI = (params) => httpCliente.get(`${BASE}/get_summary`, { params });
/** Pestaña General (DESGLOSE_TABLERO_TABS): ventas por día y la venta más grande. */
export const getSalesGeneralAPI = (params) => httpCliente.get(`${BASE}/get_general`, { params });
export const getPurchasesSummaryAPI = (params) => httpCliente.get(`${BASE}/get_purchases_summary`, { params });
export const getBillingSummaryAPI = (params) => httpCliente.get(`${BASE}/get_billing_summary`, { params });

/** Ventas por mes con el producto del mes (filtros opcionales prdId, cusId). */
export const getSalesMonthlyAPI = (params) => httpCliente.get(`${BASE}/get_monthly`, { params });

/** Top de productos o clientes (dimension), con filtros de producto, cliente y mes. */
export const getSalesRankingAPI = (params) => httpCliente.get(`${BASE}/get_ranking`, { params });

/** Ventas de las que sale una cifra (último nivel del drill-down). */
export const paginationDashboardSalesAPI = (params) => httpCliente.post(`${BASE}/pagination_sales`, params);

/** Clientes que dejaron de comprar. */
export const paginationInactiveCustomersAPI = (params) => httpCliente.post(`${BASE}/pagination_inactive_customers`, params);

// — Fase 2 (SPEC_TABLERO, decisiones 12–23) —

/** Lo devuelto en notas crédito emitidas en el periodo. */
export const getReturnsSummaryAPI = (params) => httpCliente.get(`${BASE}/get_returns_summary`, { params });

/** Lo más devuelto por producto, motivo o cliente (dimension). */
export const getReturnsRankingAPI = (params) => httpCliente.get(`${BASE}/get_returns_ranking`, { params });

/** Notas crédito con devolución del periodo (filtros prdId, trrId, cusId). */
export const paginationReturnsAPI = (params) => httpCliente.post(`${BASE}/pagination_returns`, params);

/** Valor del inventario, riesgo por vencimiento y productos bajo el mínimo (foto de hoy). */
export const getInventorySummaryAPI = () => httpCliente.get(`${BASE}/get_inventory_summary`);

/** Lotes con existencia de un tramo de vencimiento (bucket). */
export const paginationExpiryLotsAPI = (params) => httpCliente.post(`${BASE}/pagination_expiry_lots`, params);

/** Productos con existencia y sin ventas en los últimos días (days). */
export const paginationIdleProductsAPI = (params) => httpCliente.post(`${BASE}/pagination_idle_products`, params);

/** Proveedores a los que más se compró en el periodo. */
export const getPurchasesRankingAPI = (params) => httpCliente.get(`${BASE}/get_purchases_ranking`, { params });

/** Compras confirmadas del periodo (filtro supId). */
export const paginationDashboardPurchasesAPI = (params) => httpCliente.post(`${BASE}/pagination_purchases`, params);
