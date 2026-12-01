// Llamadas de /api/admin/brands (patrón maestro, DEC-021).
import { createMasterApi } from 'api/services/masterApi';

export const brandsApi = createMasterApi('admin/brands', { entity: 'brand', plural: 'brands', idField: 'braId' });
