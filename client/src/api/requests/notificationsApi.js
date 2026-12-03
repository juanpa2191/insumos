// Notificaciones de la campana (SPEC_NOTIFICACIONES, etapa D). De autoservicio: el servidor toma el usuario de la sesión.
import httpCliente from 'api/services/httpCliente';

export const paginationNotificationsAPI = (params) => httpCliente.post('/app/notifications/pagination_notifications', params);
export const getUnreadCountAPI = () => httpCliente.get('/app/notifications/get_unread_count');
export const readNotificationAPI = (ntfId) => httpCliente.put('/app/notifications/read_notification', { ntfId });
export const readAllNotificationsAPI = () => httpCliente.put('/app/notifications/read_all_notifications');

// Notificaciones push (DESGLOSE_NOTIFICACIONES_ETAPA_F): cada usuario suscribe sus propios navegadores.
export const getPushConfigAPI = () => httpCliente.get('/app/notifications/get_push_config');
export const savePushSubscriptionAPI = (subscription) => httpCliente.post('/app/notifications/save_push_subscription', subscription);
export const deletePushSubscriptionAPI = (endpoint) => httpCliente.put('/app/notifications/delete_push_subscription', { endpoint });
