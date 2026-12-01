// Las seis llamadas estándar de un catálogo del patrón maestro (DEC-020, DEC-021). Cada catálogo las
// expone desde su api/requests/<módulo>Api.js.
import httpCliente from 'api/services/httpCliente';
import { idempotencyConfig } from 'utils/idempotency';

/**
 * @param {string} base  Prefijo del módulo: 'admin/brands'.
 * @param {{ entity: string, plural: string, idField: string }} names  Sufijos de las rutas y nombre del id.
 */
export const createMasterApi = (base, { entity, plural, idField }) =>
  Object.freeze({
    idField,
    pagination: (params) => httpCliente.post(`/${base}/pagination_${plural}`, params),
    get: (id) => httpCliente.get(`/${base}/get_${entity}`, { params: { [idField]: id } }),
    select: (includeId) => httpCliente.get(`/${base}/get_${plural}_select`, { params: { includeId } }),
    save: (params, idempotencyKey) => httpCliente.post(`/${base}/save_${entity}`, params, idempotencyConfig(idempotencyKey)),
    changeStatus: (id, staId) => httpCliente.put(`/${base}/change_status_${entity}`, { [idField]: id, staId }),
    remove: (id) => httpCliente.put(`/${base}/delete_${entity}`, { [idField]: id })
  });
