// Llamadas de /api/app/settings (parámetros generales).
import httpCliente from 'api/services/httpCliente';

const BASE = '/app/settings';

export const getSettingsAPI = () => httpCliente.get(`${BASE}/get_settings`);
export const saveSettingAPI = (key, value) => httpCliente.put(`${BASE}/save_setting`, { key, value });
