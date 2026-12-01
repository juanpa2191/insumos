// Controllers y rutas de un catálogo del patrón maestro (DEC-020). Mismo contrato que
// security/profiles: el autor sale de la sesión (DEC-005) y la clave de idempotencia del encabezado.
import express from "express";
import { verifyToken } from "../middlewares/authjwt.middleware.js";
import { requirePermission } from "../middlewares/requirePermission.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { auditContext } from "../services/audit.service.js";
import { IDEMPOTENCY_HEADER } from "../services/idempotency.service.js";
import { createMasterSchemas } from "./masterValidation.utils.js";

const handle = (fn) => async (req, res, next) => {
  try {
    const { status = 200, body } = await fn(req);
    return res.status(status).json(body);
  } catch (err) {
    return next(err);
  }
};

export const createMasterControllers = (config, service) => {
  const { idField } = config;
  return Object.freeze({
    pagination: handle(async (req) => ({ body: await service.pagination(req.body) })),
    get: handle(async (req) => ({ body: await service.get(req.query[idField]) })),
    select: handle(async (req) => ({ body: await service.select({ includeId: req.query.includeId }) })),
    save: handle(async (req) => {
      const id = req.body[idField] || 0;
      const values = Object.fromEntries(config.fields.map((f) => [f.name, req.body[f.name]]));
      const body = await service.save({ id, values, ctx: auditContext(req), idempotencyKey: req.get(IDEMPOTENCY_HEADER) || null });
      return { status: id ? 200 : 201, body };
    }),
    changeStatus: handle(async (req) => ({
      body: await service.changeStatus({ id: req.body[idField], staId: req.body.staId, ctx: auditContext(req) }),
    })),
    remove: handle(async (req) => ({ body: await service.remove({ id: req.body[idField], ctx: auditContext(req) }) })),
  });
};

/** Las seis rutas del catálogo, todas con verifyToken → requirePermission → esquema → validate. */
export const createMasterRouter = (config, service) => {
  const { entity, plural } = config.routes;
  const P = config.permissions;
  const schemas = createMasterSchemas(config);
  const controllers = createMasterControllers(config, service);
  const routes = express.Router();

  routes.post(`/pagination_${plural}`, verifyToken, requirePermission(P.view), schemas.pagination, validate, controllers.pagination);
  routes.get(`/get_${entity}`, verifyToken, requirePermission(P.view), schemas.get, validate, controllers.get);
  // Selector (DEC-018): solo sesión. Un catálogo de nombres no es sensible; cada formulario que lo usa tiene su permiso.
  routes.get(`/get_${plural}_select`, verifyToken, schemas.select, validate, controllers.select);
  routes.post(
    `/save_${entity}`,
    verifyToken,
    requirePermission((req) => (Number(req.body[config.idField]) > 0 ? P.edit : P.create)),
    schemas.save,
    validate,
    controllers.save
  );
  routes.put(`/change_status_${entity}`, verifyToken, requirePermission(P.changeStatus), schemas.changeStatus, validate, controllers.changeStatus);
  routes.put(`/delete_${entity}`, verifyToken, requirePermission(P.delete), schemas.remove, validate, controllers.remove);

  return routes;
};
