// Llamadas de /api/app/settings (parámetros generales).
import httpCliente from 'api/services/httpCliente';

const BASE = '/app/settings';

export const getSettingsAPI = () => httpCliente.get(`${BASE}/get_settings`);
export const saveSettingAPI = (key, value) => httpCliente.put(`${BASE}/save_setting`, { key, value });

// Imágenes de la empresa para la cuenta de cobro: logo, firma y QR de pago (DESGLOSE_COBRO_ETAPA1, P3).
export const getCompanyImagesAPI = () => httpCliente.get(`${BASE}/get_company_images`);
export const getCompanyImageAPI = (key) => httpCliente.get(`${BASE}/get_company_image`, { params: { key }, responseType: 'blob' });
export const saveCompanyImageAPI = (key, dataUrl) => httpCliente.post(`${BASE}/save_company_image`, { key, dataUrl });
export const deleteCompanyImageAPI = (key) => httpCliente.post(`${BASE}/delete_company_image`, { key });
