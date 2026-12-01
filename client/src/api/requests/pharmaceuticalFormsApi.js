// Llamadas de /api/admin/pharmaceuticalForms (patrón maestro, DEC-021).
import { createMasterApi } from 'api/services/masterApi';

export const pharmaceuticalFormsApi = createMasterApi('admin/pharmaceuticalForms', { entity: 'pharmaceutical_form', plural: 'pharmaceutical_forms', idField: 'phfId' });
