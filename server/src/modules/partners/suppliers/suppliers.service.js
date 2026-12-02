// Proveedores: CRUD complejo sin hijos (docs/specs/SPEC_PROVEEDORES.md), con la forma de clientes.
// Bloqueo del proveedor al editar, idempotencia (DEC-016) y bitácora en la misma transacción (DEC-007).
import { prisma } from "../../../common/configs/prismaClient.js";
import { ACTIVE_STATUS, DELETED_STATUS, STATUS_NAMES } from "../../../common/constants/status.constants.js";
import { identityDocumentTypeById } from "../../../common/constants/identityDocumentTypes.constants.js";
import { withLockedTransaction, withTransaction } from "../../../common/services/transaction.service.js";
import { runIdempotent } from "../../../common/services/idempotency.service.js";
import { AUDIT_ENTITIES, AUDIT_OPERATIONS, diffFields, writeAudit } from "../../../common/services/audit.service.js";
import { containsFilter, countByStatus, filtersWhere, idFilter, MAX_ROWS, paginate, resolveOrderBy } from "../../../common/utils/pagination.utils.js";
import { findExportRows, renderExport } from "../../../common/services/export.service.js";
import { countBy, facetOptions, locationFacets, withoutFilters } from "../../../common/utils/facets.utils.js";
import { USER_NAME_SELECT, userFullName } from "../../../common/utils/user.utils.js";
import { httpError, notFound } from "../../../common/utils/httpError.utils.js";
import { formatDocument, PERSON_TYPE_NAMES } from "../../../common/utils/identityDocument.utils.js";
import { assertMunicipalitiesExist } from "../references/references.service.js";
import { MESSAGES, resolveSupplier } from "./suppliersTerms.js";

const AUDITED_FIELDS = [
  "idt_id",
  "sup_document_number",
  "sup_check_digit",
  "sup_person_type",
  "sup_business_name",
  "sup_trade_name",
  "sup_phone",
  "sup_email",
  "sup_address",
  "mun_id",
  "sta_id",
];

export const SUPPLIER_SORT_FIELDS = Object.freeze({
  businessName: (dir) => [{ sup_business_name: dir }, { sup_id: "asc" }],
  document: (dir) => [{ sup_document_number: dir }, { sup_id: "asc" }],
  updatedAt: (dir) => [{ sup_update_at: dir }, { sup_id: "asc" }],
  status: (dir) => [{ sta_id: dir }, { sup_business_name: "asc" }],
});

const SELECT = Object.freeze({
  sup_id: true,
  idt_id: true,
  sup_document_number: true,
  sup_check_digit: true,
  sup_person_type: true,
  sup_business_name: true,
  sup_trade_name: true,
  sup_phone: true,
  sup_email: true,
  sup_address: true,
  mun_id: true,
  sta_id: true,
  sup_update_at: true,
  sup_update_by: true,
  updated_by_user: USER_NAME_SELECT,
  tbl_municipalities: { select: { mun_name: true, dep_id: true, tbl_departments: { select: { dep_name: true } } } },
});

const toDto = (row) => {
  const type = identityDocumentTypeById(row.idt_id);
  const municipality = row.tbl_municipalities;
  return {
    supId: row.sup_id,
    idtId: row.idt_id,
    documentTypeKey: type?.key ?? null,
    documentTypeName: type?.name ?? null,
    documentNumber: row.sup_document_number,
    checkDigit: row.sup_check_digit,
    documentText: formatDocument(row.sup_document_number, row.sup_check_digit),
    personType: row.sup_person_type,
    personTypeName: PERSON_TYPE_NAMES[row.sup_person_type] ?? null,
    businessName: row.sup_business_name,
    tradeName: row.sup_trade_name,
    phone: row.sup_phone,
    email: row.sup_email,
    address: row.sup_address,
    munId: row.mun_id,
    depId: municipality?.dep_id ?? null,
    municipalityName: municipality?.mun_name ?? null,
    departmentName: municipality?.tbl_departments.dep_name ?? null,
    cityText: municipality ? `${municipality.mun_name} (${municipality.tbl_departments.dep_name})` : null,
    staId: row.sta_id,
    statusName: STATUS_NAMES[row.sta_id],
    updatedAt: row.sup_update_at,
    updatedBy: row.sup_update_by,
    updatedByName: userFullName(row.updated_by_user),
  };
};

/** Filtros y orden del listado; los usa también el reporte (DEC-027). */
export const supplierListQuery = ({ staId, sortField, sortOrder, document, name, depId, munId, personType, supId }) => {
  const text = typeof name === "string" ? name.trim() : "";
  const department = idFilter("dep_id", depId);
  const where = filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
    containsFilter("sup_document_number", typeof document === "string" ? document.replaceAll(/[\s.-]/g, "") : document),
    text ? { OR: [{ sup_business_name: { contains: text } }, { sup_trade_name: { contains: text } }] } : null,
    department ? { tbl_municipalities: department } : null,
    idFilter("mun_id", munId),
    personType ? { sup_person_type: personType } : null,
    idFilter("sup_id", supId),
  ]);
  return {
    where,
    whereWithStatus: staId ? { AND: [where, { sta_id: staId }] } : where,
    orderBy: resolveOrderBy(SUPPLIER_SORT_FIELDS, sortField, sortOrder, "businessName"),
  };
};

export const paginationSuppliers = async ({ first, rows, page, limit, ...filters }) => {
  const { where, whereWithStatus, orderBy } = supplierListQuery(filters);
  const [result, statusCounts] = await Promise.all([
    paginate(prisma.tbl_suppliers, { where: whereWithStatus, select: SELECT, orderBy }, { first, rows, page, limit }),
    countByStatus(prisma.tbl_suppliers, where),
  ]);
  return { ...result, results: result.results.map(toDto), statusCounts };
};

/** Ubicación de los proveedores que cumplen `where`, como filas para locationFacets. */
const locationRows = async (where) => {
  const rows = await prisma.tbl_suppliers.findMany({
    where,
    select: { sup_id: true, mun_id: true, tbl_municipalities: { select: { mun_name: true, dep_id: true, tbl_departments: { select: { dep_name: true } } } } },
  });
  return rows.map((row) => ({
    ownerId: row.sup_id,
    munId: row.mun_id,
    munName: row.tbl_municipalities.mun_name,
    depId: row.tbl_municipalities.dep_id,
    depName: row.tbl_municipalities.tbl_departments.dep_name,
  }));
};

/**
 * Opciones de los desplegables del listado (DEC-040): departamentos, municipios y tipos de persona
 * de los proveedores que dejan pasar los demás filtros, con su conteo.
 */
export const getSupplierFilterOptions = async ({ first, rows, page, limit, sortField, sortOrder, ...filters }) => {
  const whereWithout = (keys) => supplierListQuery(withoutFilters(filters, keys)).whereWithStatus;
  const [departmentRows, municipalityRows, personTypes] = await Promise.all([
    locationRows(whereWithout(["depId", "munId"])),
    locationRows(whereWithout(["munId"])),
    countBy(prisma.tbl_suppliers, whereWithout(["personType"]), "sup_person_type"),
  ]);
  return {
    ...locationFacets({ departmentRows, municipalityRows, depId: filters.depId, munId: filters.munId }),
    personType: facetOptions(personTypes, (key) => PERSON_TYPE_NAMES[key], filters.personType),
  };
};

const EXPORT_COLUMNS = Object.freeze([
  { header: "Tipo", key: "documentTypeKey", width: 6 },
  { header: "Documento", key: "documentText", width: 16 },
  { header: "Razón social", key: "businessName", width: 34, wrap: true },
  { header: "Nombre comercial", key: "tradeName", width: 24, wrap: true },
  { header: "Persona", key: "personTypeName", width: 10 },
  { header: "Teléfono", key: "phone", width: 14 },
  { header: "Correo", key: "email", width: 26 },
  { header: "Dirección", key: "address", width: 30, wrap: true },
  { header: "Municipio", key: "municipalityName", width: 16 },
  { header: "Departamento", key: "departmentName", width: 16 },
  { header: "Estado", key: "statusName", width: 10 },
]);

const describeFilters = async ({ document, name, depId, munId, personType, staId }) => {
  const department = depId ? await prisma.tbl_departments.findUnique({ where: { dep_id: depId }, select: { dep_name: true } }) : null;
  const municipality = munId ? await prisma.tbl_municipalities.findUnique({ where: { mun_id: munId }, select: { mun_name: true } }) : null;
  const entries = [
    ["Documento", document],
    ["Nombre", name],
    ["Departamento", depId ? (department?.dep_name ?? `#${depId}`) : null],
    ["Municipio", munId ? (municipality?.mun_name ?? `#${munId}`) : null],
    ["Persona", personType ? PERSON_TYPE_NAMES[personType] : null],
    ["Estado", staId ? STATUS_NAMES[staId] : null],
  ];
  return entries.filter(([, value]) => value).map(([label, value]) => ({ label, value: String(value) }));
};

export const exportSuppliers = async ({ format, first, rows, page, limit, ...filters }) => {
  const { whereWithStatus, orderBy } = supplierListQuery(filters);
  const found = await findExportRows(prisma.tbl_suppliers, { where: whereWithStatus, select: SELECT, orderBy });
  return renderExport({ format, title: "Proveedores", columns: EXPORT_COLUMNS, rows: found.map(toDto), filters: await describeFilters(filters) });
};

export const getSupplier = async (supId) => {
  const row = await prisma.tbl_suppliers.findFirst({ where: { sup_id: supId, sta_id: { not: DELETED_STATUS } }, select: SELECT });
  if (!row) throw notFound(MESSAGES.notFound);
  return toDto(row);
};

/** Selector (DEC-018): solo activos, más includeId si no está eliminado; sin paginar, tope fijo. */
export const getSuppliersSelect = async ({ includeId }) => {
  const rows = await prisma.tbl_suppliers.findMany({
    where: { OR: [{ sta_id: ACTIVE_STATUS }, ...(includeId ? [{ sup_id: includeId, sta_id: { not: DELETED_STATUS } }] : [])] },
    select: { sup_id: true, sup_document_number: true, sup_check_digit: true, sup_business_name: true, sta_id: true },
    orderBy: { sup_business_name: "asc" },
    take: MAX_ROWS,
  });
  return rows.map((row) => ({
    value: row.sup_id,
    label: `${formatDocument(row.sup_document_number, row.sup_check_digit)} · ${row.sup_business_name}`,
    staId: row.sta_id,
  }));
};

const assertDocumentAvailable = async (tx, data, exceptId) => {
  const duplicate = await tx.tbl_suppliers.findFirst({
    where: {
      idt_id: data.idt_id,
      sup_document_number: data.sup_document_number,
      sta_id: { not: DELETED_STATUS },
      ...(exceptId ? { sup_id: { not: exceptId } } : {}),
    },
    select: { sup_id: true },
  });
  if (duplicate) throw httpError(409, MESSAGES.duplicateDocument);
};

const idempotencyTarget = {
  model: "tbl_suppliers",
  keyField: "sup_idempotency_key",
  hashField: "sup_idempotency_hash",
  ownerField: "sup_create_by",
  replay: (row) => ({ message: "Proveedor creado.", supId: row.sup_id }),
};

/** Crea (supId 0 o ausente) o edita. `save` no toca el estado (DEC-020). */
export const saveSupplier = async ({ supId, input, ctx, idempotencyKey }) => {
  const { data } = resolveSupplier(input);

  if (!supId) {
    return runIdempotent({
      target: idempotencyTarget,
      key: idempotencyKey,
      ownerId: ctx.useId,
      payload: data,
      execute: (idempotencyData) =>
        withTransaction(async (tx) => {
          await assertMunicipalitiesExist(tx, [data.mun_id]);
          await assertDocumentAvailable(tx, data);
          const created = await tx.tbl_suppliers.create({
            data: { ...data, ...idempotencyData, sta_id: ACTIVE_STATUS, sup_create_by: ctx.useId, sup_update_by: ctx.useId },
            select: { sup_id: true },
          });
          await writeAudit(tx, {
            entity: AUDIT_ENTITIES.SUPPLIER,
            recordId: created.sup_id,
            operation: AUDIT_OPERATIONS.CREATE,
            ctx,
            changes: diffFields({}, { ...data, sta_id: ACTIVE_STATUS }, AUDITED_FIELDS),
          });
          return { message: "Proveedor creado.", supId: created.sup_id };
        }),
    });
  }

  return withLockedTransaction(
    { PROVEEDOR: supId },
    async (tx) => {
      const before = await tx.tbl_suppliers.findUnique({ where: { sup_id: supId } });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
      await assertMunicipalitiesExist(tx, [data.mun_id]);
      await assertDocumentAvailable(tx, data, supId);
      await tx.tbl_suppliers.update({ where: { sup_id: supId }, data: { ...data, sup_update_by: ctx.useId } });
      const changes = diffFields(before, data, AUDITED_FIELDS);
      if (changes.length) {
        await writeAudit(tx, { entity: AUDIT_ENTITIES.SUPPLIER, recordId: supId, operation: AUDIT_OPERATIONS.UPDATE, ctx, changes });
      }
      return { message: "Proveedor actualizado." };
    },
    { idempotent: true }
  );
};

export const changeStatusSupplier = ({ supId, staId, ctx }) =>
  withLockedTransaction(
    { PROVEEDOR: supId },
    async (tx) => {
      const before = await tx.tbl_suppliers.findUnique({ where: { sup_id: supId } });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
      if (before.sta_id === staId) return { message: "El proveedor ya tenía ese estado." };
      await tx.tbl_suppliers.update({ where: { sup_id: supId }, data: { sta_id: staId, sup_update_by: ctx.useId } });
      await writeAudit(tx, {
        entity: AUDIT_ENTITIES.SUPPLIER,
        recordId: supId,
        operation: AUDIT_OPERATIONS.CHANGE_STATUS,
        ctx,
        changes: diffFields(before, { sta_id: staId }, AUDITED_FIELDS),
      });
      return { message: staId === ACTIVE_STATUS ? "Proveedor activado." : "Proveedor desactivado." };
    },
    { idempotent: true }
  );

/** Eliminación lógica con evidencia (DEC-006). Con `purchases/`, aquí se rechazará el proveedor con compras. */
export const deleteSupplier = ({ supId, ctx }) =>
  withLockedTransaction({ PROVEEDOR: supId }, async (tx) => {
    const before = await tx.tbl_suppliers.findUnique({ where: { sup_id: supId } });
    if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
    // Un proveedor con compras no se elimina (SPEC_PROVEEDORES): se desactiva.
    const purchases = await tx.tbl_purchases.count({ where: { sup_id: supId, sta_id: { not: DELETED_STATUS } } });
    if (purchases > 0) throw httpError(409, MESSAGES.hasPurchases);
    await tx.tbl_suppliers.update({
      where: { sup_id: supId },
      data: { sta_id: DELETED_STATUS, sup_delete_by: ctx.useId, sup_delete_at: new Date(), sup_update_by: ctx.useId },
    });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.SUPPLIER,
      recordId: supId,
      operation: AUDIT_OPERATIONS.DELETE,
      ctx,
      changes: diffFields(before, { sta_id: DELETED_STATUS }, AUDITED_FIELDS),
    });
    return { message: "Proveedor eliminado." };
  });
