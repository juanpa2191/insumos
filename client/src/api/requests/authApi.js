import httpCliente from 'api/services/httpCliente';

export const loginAPI = (email, password) => httpCliente.post('/auth/login', { email, password });
export const logoutAPI = () => httpCliente.post('/auth/logout');
export const verifyTokenAPI = () => httpCliente.get('/auth/verify_token');
export const updateThemeModeAPI = (themeMode) => httpCliente.put('/auth/update_theme_mode', { themeMode });
export const updatePasswordAPI = (currentPassword, newPassword) =>
  httpCliente.put('/auth/update_password', { currentPassword, newPassword });

// Recuperación por correo (DEC-004): el código llega solo por correo.
export const forgotPasswordAPI = (email) => httpCliente.post('/auth/forgot_password', { email });
export const resetPasswordAPI = ({ email, code, newPassword }) => httpCliente.post('/auth/reset_password', { email, code, newPassword });
