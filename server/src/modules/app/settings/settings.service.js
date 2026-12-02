// Parámetros generales (docs/specs/SPEC_CATALOGO_PRODUCTOS.md). Las claves las crea una migración y
// se declaran en settings.constants.js con su validación; aquí solo se lee y se edita el valor.
// Cada cambio va a la bitácora con el valor anterior y el nuevo (DEC-007).
import { prisma } from "../../../common/configs/prismaClient.js";
import { parseSettingValue, settingByKey } from "../../../common/constants/settings.constants.js";
import { withLockedTransaction } from "../../../common/services/transaction.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, diffFields, writeAudit } from "../../../common/services/audit.service.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";

const NOT_FOUND = "No se encontró el parámetro.";

const toDto = (row) => {
  const definition = settingByKey(row.set_key);
  return {
    setId: row.set_id,
    key: row.set_key,
    name: row.set_name,
    value: row.set_value,
    type: definition?.type ?? null,
    min: definition?.min ?? null,
    max: definition?.max ?? null,
    maxLength: definition?.maxLength ?? null,
    multiline: definition?.multiline ?? false,
    required: definition?.required ?? true,
    group: definition?.group ?? null,
    updatedAt: row.set_update_at,
    updatedByName: userFullName(row.updated_by_user),
  };
};

const SELECT = Object.freeze({
  set_id: true,
  set_key: true,
  set_name: true,
  set_value: true,
  set_update_at: true,
  updated_by_user: USER_NAME_SELECT,
});

/** Solo las claves declaradas en el código: una fila sin definición no se muestra ni se edita. */
export const getSettings = async () => {
  const rows = await prisma.tbl_settings.findMany({ select: SELECT, orderBy: { set_id: "asc" } });
  return rows.filter((row) => settingByKey(row.set_key)).map(toDto);
};

/** Valor vigente de un parámetro, ya validado; si la fila falta o es inválida, el valor inicial. */
export const getSettingValue = async (key) => {
  const definition = settingByKey(key);
  if (!definition) throw new Error(`Parámetro no declarado: ${key}`);
  const row = await prisma.tbl_settings.findUnique({ where: { set_key: key }, select: { set_value: true } });
  return parseSettingValue(definition, row?.set_value) ?? definition.defaultValue;
};

export const saveSetting = async ({ key, value, ctx }) => {
  const definition = settingByKey(key);
  if (!definition) throw notFound(NOT_FOUND);
  const normalized = parseSettingValue(definition, value);
  if (normalized === null) throw httpError(400, definition.invalidMessage);

  return withLockedTransaction(
    { PARAMETRO: definition.id },
    async (tx) => {
      const before = await tx.tbl_settings.findUnique({ where: { set_id: definition.id } });
      if (!before) throw notFound(NOT_FOUND);
      if (before.set_value === normalized) return { message: "El parámetro ya tenía ese valor." };
      await tx.tbl_settings.update({ where: { set_id: definition.id }, data: { set_value: normalized, set_update_by: ctx.useId } });
      await writeAudit(tx, {
        entity: AUDIT_ENTITIES.SETTING,
        recordId: key,
        operation: AUDIT_OPERATIONS.UPDATE,
        ctx,
        changes: diffFields(before, { set_value: normalized }, ["set_value"]),
      });
      return { message: "Parámetro actualizado." };
    },
    { idempotent: true }
  );
};
