// Llamadas de /api/admin/administrationRoutes (patrón maestro, DEC-021).
import { createMasterApi } from 'api/services/masterApi';

export const administrationRoutesApi = createMasterApi('admin/administrationRoutes', { entity: 'administration_route', plural: 'administration_routes', idField: 'adrId' });
