// Llamadas de /api/admin/presentations (patrón maestro, DEC-021).
import { createMasterApi } from 'api/services/masterApi';

export const presentationsApi = createMasterApi('admin/presentations', { entity: 'presentation', plural: 'presentations', idField: 'prsId' });
