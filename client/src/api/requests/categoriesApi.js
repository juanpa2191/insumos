// Llamadas de /api/admin/categories (patrón maestro, DEC-021).
import { createMasterApi } from 'api/services/masterApi';

export const categoriesApi = createMasterApi('admin/categories', { entity: 'category', plural: 'categories', idField: 'catId' });
