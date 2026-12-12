// Llamadas de /api/purchasing/purchases (docs/specs/SPEC_COMPRAS.md). Las transiciones llevan siempre
// Idempotency-Key (WORKFLOW_STANDARD, regla 6).
import httpCliente from 'api/services/httpCliente';
import { idempotencyConfig } from 'utils/idempotency';

const BASE = '/purchasing/purchases';

export const paginationPurchasesAPI = (params) => httpCliente.post(`${BASE}/pagination_purchases`, params);

/** Opciones de los desplegables del listado (DEC-040). */
export const getPurchaseFilterOptionsAPI = (params) => httpCliente.post(`${BASE}/get_purchases_filter_options`, params);

export const exportPurchasesAPI = (params) => httpCliente.post(`${BASE}/export_purchases`, params, { responseType: 'blob', timeout: 120000 });

export const getPurchaseAPI = (purId) => httpCliente.get(`${BASE}/get_purchase`, { params: { purId } });

/** Último costo e IVA de un producto con un proveedor, para proponerlos en la línea. */
export const getSupplierProductCostAPI = (supId, prdId) => httpCliente.get(`${BASE}/get_supplier_product_cost`, { params: { supId, prdId } });

/** Siglas del número de factura que usó el proveedor (FEVM, FEM, FAC…), la más reciente primero. */
export const getSupplierInvoicePrefixesAPI = (supId) => httpCliente.get(`${BASE}/get_supplier_invoice_prefixes`, { params: { supId } });

/** Lotes ya recibidos de un producto, el último primero: se proponen en la línea. */
export const getProductLotsAPI = (prdId) => httpCliente.get(`${BASE}/get_product_lots`, { params: { prdId } });

/** Importes de las líneas mientras se digita (los calcula el servidor, DEC-024). */
export const calculatePurchaseAPI = ({ lines, discountPercent }) => httpCliente.post(`${BASE}/calculate_purchase`, { lines, discountPercent });

/**
 * Lee la foto de la factura (DESGLOSE_LECTURA_FOTO): la foto va en binario; no guarda nada. Puede tardar
 * hasta un minuto: el lector corre en el servidor.
 */
export const readInvoicePhotoAPI = (photo, supId) =>
  httpCliente.post(`${BASE}/read_invoice_photo`, photo, {
    params: supId ? { supId } : undefined,
    headers: { 'Content-Type': photo.type || 'image/jpeg' },
    timeout: 150000
  });

/**
 * Lee el XML o el .zip de la factura electrónica (DESGLOSE_LECTURA_XML): el archivo va en binario y el
 * servidor reconoce el tipo por el contenido. Responde lo mismo que la foto; no guarda nada.
 */
export const readInvoiceXmlAPI = (file, supId) =>
  httpCliente.post(`${BASE}/read_invoice_xml`, file, {
    params: supId ? { supId } : undefined,
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 60000
  });

/** Cantidad y costo con la equivalencia "N de la factura = M del producto" (los calcula el servidor). */
export const convertInvoiceUnitsAPI = ({ quantity, unitCost, invoiceUnits, productUnits }) =>
  httpCliente.post(`${BASE}/convert_invoice_units`, { quantity, unitCost, invoiceUnits, productUnits });

export const savePurchaseAPI = (params, idempotencyKey) => httpCliente.post(`${BASE}/save_purchase`, params, idempotencyConfig(idempotencyKey));

export const deletePurchaseAPI = (purId) => httpCliente.put(`${BASE}/delete_purchase`, { purId });

export const confirmPurchaseAPI = (purId, idempotencyKey) => httpCliente.post(`${BASE}/confirm_purchase`, { purId }, idempotencyConfig(idempotencyKey));

export const cancelPurchaseAPI = ({ purId, trrId, observation }, idempotencyKey) =>
  httpCliente.post(`${BASE}/cancel_purchase`, { purId, trrId, observation }, idempotencyConfig(idempotencyKey));

export const getCancelReasonsAPI = () => httpCliente.get(`${BASE}/get_cancel_reasons`);
