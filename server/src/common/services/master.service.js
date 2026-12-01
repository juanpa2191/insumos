// Patrón maestro (DEC-020): un catálogo simple se declara con defineMaster y obtiene su service con
// createMasterService. Generaliza exactamente el comportamiento de security/profiles (módulo de
// referencia): listado con filtros en AND y conteo por estado (DEC-013, DEC-022), selector de activos
// (DEC-018), crear idempotente (DEC-016), editar con bloqueo (DEC-012), cambio de estado con permiso
// propio y eliminación lógica con evidencia (DEC-006), ambos rechazados si hay dependientes.
import { prisma } from "../configs/prismaClient.js";
import { ACTIVE_STATUS, DELETED_STATUS, INACTIVE_STATUS, STATUS_NAMES } from "../constants/status.constants.js";
import { withLockedTransaction, withTransaction } from "./transaction.service.js";
import { runIdempotent } from "./idempotency.service.js";
import { AUDIT_OPERATIONS, diffFields, writeAudit } from "./audit.service.js";
import { containsFilter, countByStatus, filtersWhere, idFilter, MAX_ROWS, paginate, resolveOrderBy } from "../utils/pagination.utils.js";
import { USER_NAME_SELECT, userFullName } from "../utils/user.utils.js";
import { httpError, notFound } from "../utils/httpError.utils.js";

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Valida y completa la declaración de un catálogo. Falla al importar si falta algo: un error de
 * declaración no debe llegar a una petición.
 *
 * @param {object} config
 * @param {string} config.model        Modelo de Prisma (tbl_brands).
 * @param {string} config.prefix       Prefijo de columnas (bra).
 * @param {string} config.idField      Nombre del id en la API (braId).
 * @param {string} config.lockEntity   Entidad de LOCK_ORDER (MARCA).
 * @param {string} config.label        Nombre en singular, en minúscula (marca).
 * @param {boolean} [config.feminine]  Concordancia de los mensajes (la marca / el laboratorio).
 * @param {{ entity: string, plural: string }} config.routes  Sufijos de las rutas (save_brand, pagination_brands).
 * @param {object} config.permissions  Entrada de PERMISSIONS (view, create, edit, delete, changeStatus).
 * @param {object[]} config.fields     { name, column, label, maxLength, required, unique, filter, sortable, uppercase, feminine }.
 * @param {object[]} [config.dependents]  { model, column, label, countDeleted, through } que impiden desactivar o
 *                                         eliminar. `through`: relación al padre de una tabla puente sin estado.
 * @param {{ entity: string }} [config.audit]  Bitácora funcional, solo si ADR-0002 la exige.
 */
export const defineMaster = (config) => {
  const required = ["model", "prefix", "idField", "lockEntity", "label", "routes", "permissions", "fields"];
  const missing = required.filter((key) => !config[key]);
  if (missing.length) throw new Error(`defineMaster: falta ${missing.join(", ")}.`);
  if (!config.routes.entity || !config.routes.plural) throw new Error("defineMaster: routes necesita entity y plural.");
  if (!config.fields.length) throw new Error("defineMaster: declara al menos un campo.");
  for (const key of ["view", "create", "edit", "delete", "changeStatus"]) {
    if (!Number.isInteger(config.permissions[key])) throw new Error(`defineMaster: falta el permiso ${key} de ${config.label}.`);
  }
  const fields = config.fields.map((field) => {
    if (!field.name || !field.column || !field.label || !field.maxLength) {
      throw new Error(`defineMaster: el campo ${field.name ?? "?"} de ${config.label} necesita name, column, label y maxLength.`);
    }
    return Object.freeze({ required: true, editable: true, ...field });
  });
  const feminine = Boolean(config.feminine);
  return Object.freeze({
    ...config,
    feminine,
    fields: Object.freeze(fields),
    dependents: Object.freeze([...(config.dependents ?? [])]),
    idColumn: `${config.prefix}_id`,
    labelField: config.labelField ?? fields[0].name,
    text: Object.freeze({
      the: `${feminine ? "la" : "el"} ${config.label}`,
      a: `${feminine ? "una" : "un"} ${config.label}`,
      title: capitalize(config.label),
      created: `${capitalize(config.label)} ${feminine ? "creada" : "creado"}.`,
      updated: `${capitalize(config.label)} ${feminine ? "actualizada" : "actualizado"}.`,
      activated: `${capitalize(config.label)} ${feminine ? "activada" : "activado"}.`,
      deactivated: `${capitalize(config.label)} ${feminine ? "desactivada" : "desactivado"}.`,
      deleted: `${capitalize(config.label)} ${feminine ? "eliminada" : "eliminado"}.`,
      sameStatus: `${capitalize(feminine ? "la" : "el")} ${config.label} ya tenía ese estado.`,
      notFound: `No se encontró ${feminine ? "la" : "el"} ${config.label}.`,
    }),
  });
};

/** Mensaje del duplicado de un campo único (también lo usa <módulo>.uniques.js, DEC-036). */
export const duplicateMessage = (config, field) =>
  `Ya existe ${config.text.a} con ${field.feminine ? "esa" : "ese"} ${field.label}.`;

/** Nombre del índice UNIQUE de un campo, por convención: uq_<tabla sin tbl_>_<campo>_active. */
export const uniqueIndexName = (config, field) => `uq_${config.model.replace(/^tbl_/, "")}_${field.name}_active`;

/** Mensajes de los índices UNIQUE de un catálogo, para su <módulo>.uniques.js. */
export const masterUniques = (config) => ({
  messages: Object.fromEntries(config.fields.filter((f) => f.unique).map((f) => [uniqueIndexName(config, f), duplicateMessage(config, f)])),
  internal: [`uq_${config.model.replace(/^tbl_/, "")}_idempotency_key`],
});

const AUDIT_EXTRA_FIELDS = ["sta_id"];

export const createMasterService = (config) => {
  const { model, prefix, idColumn, lockEntity, fields, dependents, text } = config;
  const columns = fields.map((f) => f.column);
  const auditedFields = [...columns, ...AUDIT_EXTRA_FIELDS];
  const col = (suffix) => `${prefix}_${suffix}`;

  const SELECT = Object.freeze({
    [idColumn]: true,
    ...Object.fromEntries(columns.map((c) => [c, true])),
    sta_id: true,
    [col("update_at")]: true,
    [col("update_by")]: true,
    updated_by_user: USER_NAME_SELECT,
  });

  const SORT_FIELDS = Object.freeze({
    ...Object.fromEntries(
      fields.filter((f) => f.sortable).map((f) => [f.name, (dir) => [{ [f.column]: dir }, { [idColumn]: "asc" }]])
    ),
    updatedAt: (dir) => [{ [col("update_at")]: dir }, { [idColumn]: "asc" }],
    status: (dir) => [{ sta_id: dir }, { [fields[0].column]: "asc" }],
  });
  const defaultSort = fields.find((f) => f.sortable)?.name ?? "updatedAt";

  const toDto = (row) => ({
    [config.idField]: row[idColumn],
    ...Object.fromEntries(fields.map((f) => [f.name, row[f.column]])),
    staId: row.sta_id,
    statusName: STATUS_NAMES[row.sta_id],
    updatedAt: row[col("update_at")],
    updatedBy: row[col("update_by")],
    updatedByName: userFullName(row.updated_by_user),
  });

  const listWhere = (filters) =>
    filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
      ...fields.filter((f) => f.filter).map((f) => containsFilter(f.column, filters[f.name])),
      idFilter(idColumn, filters[config.idField]),
    ]);

  const pagination = async ({ staId, sortField, sortOrder, first, rows, page, limit, ...filters }) => {
    const where = listWhere(filters);
    const orderBy = resolveOrderBy(SORT_FIELDS, sortField, sortOrder, defaultSort);
    const [result, statusCounts] = await Promise.all([
      paginate(prisma[model], { where: staId ? { AND: [where, { sta_id: staId }] } : where, select: SELECT, orderBy }, { first, rows, page, limit }),
      countByStatus(prisma[model], where),
    ]);
    return { ...result, results: result.results.map(toDto), statusCounts };
  };

  const get = async (id) => {
    const row = await prisma[model].findFirst({ where: { [idColumn]: id, sta_id: { not: DELETED_STATUS } }, select: SELECT });
    if (!row) throw notFound(text.notFound);
    return toDto(row);
  };

  const labelColumn = fields.find((f) => f.name === config.labelField).column;

  /** Selector (DEC-018): solo activos, más includeId si no está eliminado; sin paginar, tope fijo. */
  const select = async ({ includeId }) => {
    const rows = await prisma[model].findMany({
      where: { OR: [{ sta_id: ACTIVE_STATUS }, ...(includeId ? [{ [idColumn]: includeId, sta_id: { not: DELETED_STATUS } }] : [])] },
      select: { [idColumn]: true, [labelColumn]: true, sta_id: true },
      orderBy: { [labelColumn]: "asc" },
      take: MAX_ROWS,
    });
    return rows.map((row) => ({ value: row[idColumn], label: row[labelColumn], staId: row.sta_id }));
  };

  const assertUniques = async (tx, data, exceptId) => {
    for (const field of fields.filter((f) => f.unique)) {
      const duplicate = await tx[model].findFirst({
        where: { [field.column]: data[field.column], sta_id: { not: DELETED_STATUS }, ...(exceptId ? { [idColumn]: { not: exceptId } } : {}) },
        select: { [idColumn]: true },
      });
      if (duplicate) throw httpError(409, duplicateMessage(config, field));
    }
  };

  const audit = (tx, recordId, operation, ctx, changes) =>
    config.audit ? writeAudit(tx, { entity: config.audit.entity, recordId, operation, ctx, changes }) : Promise.resolve();

  const idempotencyTarget = {
    model,
    keyField: col("idempotency_key"),
    hashField: col("idempotency_hash"),
    ownerField: col("create_by"),
    replay: (row) => ({ message: text.created, [config.idField]: row[idColumn] }),
  };

  /** Valores del body a columnas: texto vacío de un campo opcional → null. */
  const toData = (values) =>
    Object.fromEntries(fields.map((f) => [f.column, values[f.name] === undefined || values[f.name] === "" ? null : values[f.name]]));

  /** Crea (id 0 o ausente) o edita. `save` no toca el estado (DEC-020). */
  const save = async ({ id, values, ctx, idempotencyKey }) => {
    const data = toData(values);

    if (!id) {
      return runIdempotent({
        target: idempotencyTarget,
        key: idempotencyKey,
        ownerId: ctx.useId,
        payload: Object.fromEntries(fields.map((f) => [f.name, data[f.column]])),
        execute: (idempotencyData) =>
          withTransaction(async (tx) => {
            await assertUniques(tx, data);
            const created = await tx[model].create({
              data: { ...data, ...idempotencyData, sta_id: ACTIVE_STATUS, [col("create_by")]: ctx.useId, [col("update_by")]: ctx.useId },
              select: { [idColumn]: true },
            });
            await audit(tx, created[idColumn], AUDIT_OPERATIONS.CREATE, ctx, diffFields({}, { ...data, sta_id: ACTIVE_STATUS }, auditedFields));
            return { message: text.created, [config.idField]: created[idColumn] };
          }),
      });
    }

    return withLockedTransaction(
      { [lockEntity]: id },
      async (tx) => {
        const before = await tx[model].findUnique({ where: { [idColumn]: id } });
        if (!before || before.sta_id === DELETED_STATUS) throw notFound(text.notFound);
        // Un campo no editable conserva su valor (DEC-020: editable fijo al crear).
        for (const field of fields.filter((f) => !f.editable)) data[field.column] = before[field.column];
        await assertUniques(tx, data, id);
        await tx[model].update({ where: { [idColumn]: id }, data: { ...data, [col("update_by")]: ctx.useId } });
        const changes = diffFields(before, data, auditedFields);
        if (changes.length) await audit(tx, id, AUDIT_OPERATIONS.UPDATE, ctx, changes);
        return { message: text.updated };
      },
      { idempotent: true }
    );
  };

  /** Cuenta los dependientes con el registro ya bloqueado; el error dice cuántos y de qué. */
  const assertNoDependents = async (tx, id, action) => {
    for (const dependent of dependents) {
      // `through`: tabla puente sin estado; cuenta solo las filas cuyo padre no está eliminado.
      const notDeleted = { sta_id: { not: DELETED_STATUS } };
      const statusWhere = dependent.through ? { [dependent.through]: notDeleted } : notDeleted;
      const where = { [dependent.column]: id, ...(dependent.countDeleted ? {} : statusWhere) };
      const count = await tx[dependent.model].count({ where });
      if (count > 0) throw httpError(409, `No se puede ${action} ${text.the}: tiene ${count} ${dependent.label}.`);
    }
  };

  const changeStatus = ({ id, staId, ctx }) =>
    withLockedTransaction(
      { [lockEntity]: id },
      async (tx) => {
        const before = await tx[model].findUnique({ where: { [idColumn]: id } });
        if (!before || before.sta_id === DELETED_STATUS) throw notFound(text.notFound);
        if (before.sta_id === staId) return { message: text.sameStatus };
        if (staId === INACTIVE_STATUS) await assertNoDependents(tx, id, "desactivar");
        await tx[model].update({ where: { [idColumn]: id }, data: { sta_id: staId, [col("update_by")]: ctx.useId } });
        await audit(tx, id, AUDIT_OPERATIONS.CHANGE_STATUS, ctx, diffFields(before, { sta_id: staId }, auditedFields));
        return { message: staId === ACTIVE_STATUS ? text.activated : text.deactivated };
      },
      { idempotent: true }
    );

  /** Eliminación lógica con evidencia (DEC-006). Ya eliminado o inexistente → 404; en uso → 409. */
  const remove = ({ id, ctx }) =>
    withLockedTransaction({ [lockEntity]: id }, async (tx) => {
      const before = await tx[model].findUnique({ where: { [idColumn]: id } });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(text.notFound);
      await assertNoDependents(tx, id, "eliminar");
      await tx[model].update({
        where: { [idColumn]: id },
        data: { sta_id: DELETED_STATUS, [col("delete_by")]: ctx.useId, [col("delete_at")]: new Date(), [col("update_by")]: ctx.useId },
      });
      await audit(tx, id, AUDIT_OPERATIONS.DELETE, ctx, diffFields(before, { sta_id: DELETED_STATUS }, auditedFields));
      return { message: text.deleted };
    });

  return Object.freeze({ pagination, get, select, save, changeStatus, remove });
};
