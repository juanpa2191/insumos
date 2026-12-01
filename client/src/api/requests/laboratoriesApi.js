// Llamadas de /api/admin/laboratories (patrón maestro, DEC-021).
import { createMasterApi } from 'api/services/masterApi';

export const laboratoriesApi = createMasterApi('admin/laboratories', { entity: 'laboratory', plural: 'laboratories', idField: 'labId' });
