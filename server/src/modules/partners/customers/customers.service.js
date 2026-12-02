// Clientes: CRUD complejo (COMPLEX_CRUD, docs/specs/SPEC_CLIENTES.md). Las reglas del documento y de las
// direcciones viven en customersTerms.js; aquí, la persistencia: bloqueo del cliente al editar,
// direcciones sincronizadas con el padre, idempotencia (DEC-016) y bitácora en la misma transacción
// (DEC-007), con las direcciones como un campo más del cliente.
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
import { assertMunicipalitiesExist } from "../references/references.service.js";
import { addressesText, formatDocument, MESSAGES, PERSON_TYPE_NAMES, resolveCustomer } from "./customersTerms.js";

/** Columnas auditadas, más las direcciones como texto ("addresses"). */
const AUDITED_FIELDS = [
  "idt_id",
  "cus_document_number",
  "cus_check_digit",
  "cus_person_type",
  "cus_business_name",
  "cus_trade_name",
  "cus_phone",
  "cus_email",
  "cus_contact_name",
  "cus_contact_phone",
  "cus_notes",
  "sta_id",
  "addresses",
];

export const CUSTOMER_SORT_FIELDS = Object.freeze({
  businessName: (dir) => [{ cus_business_name: dir }, { cus_id: "asc" }],
  document: (dir) => [{ cus_document_number: dir }, { cus_id: "asc" }],
  updatedAt: (dir) => [{ cus_update_at: dir }, { cus_id: "asc" }],
  status: (dir) => [{ sta_id: dir }, { cus_business_name: "asc" }],
});

const MUNICIPALITY_SELECT = Object.freeze({ select: { mun_name: true, dep_id: true, tbl_departments: { select: { dep_name: true } } } });

const ADDRESS_SELECT = Object.freeze({
  cad_id: true,
  cad_name: true,
  cad_address: true,
  mun_id: true,
  cad_phone: true,
  cad_delivery_notes: true,
  cad_is_main: true,
  cad_order: true,
  tbl_municipalities: MUNICIPALITY_SELECT,
});

const LIST_SELECT = Object.freeze({
  cus_id: true,
  idt_id: true,
  cus_document_number: true,
  cus_check_digit: true,
  cus_person_type: true,
  cus_business_name: true,
  cus_trade_name: true,
  cus_phone: true,
  cus_email: true,
  cus_contact_name: true,
  cus_contact_phone: true,
  cus_notes: true,
  sta_id: true,
  cus_update_at: true,
  cus_update_by: true,
  updated_by_user: USER_NAME_SELECT,
  // Solo la principal: es la que muestra el listado y la que imprime la cuenta de cobro.
  tbl_customer_addresses: { where: { cad_is_main: true }, select: ADDRESS_SELECT, take: 1 },
});

const DETAIL_SELECT = Object.freeze({
  ...LIST_SELECT,
  // Las inactivas (quitadas del cliente pero usadas por una venta) no se muestran ni se editan.
  tbl_customer_addresses: { where: { cad_active: true }, select: ADDRESS_SELECT, orderBy: { cad_order: "asc" } },
});

const cityText = (municipality) => (municipality ? `${municipality.mun_name} (${municipality.tbl_departments.dep_name})` : null);

const toAddressDto = (a) => ({
  cadId: a.cad_id,
  name: a.cad_name,
  address: a.cad_address,
  munId: a.mun_id,
  depId: a.tbl_municipalities?.dep_id ?? null,
  municipalityName: a.tbl_municipalities?.mun_name ?? null,
  departmentName: a.tbl_municipalities?.tbl_departments.dep_name ?? null,
  cityText: cityText(a.tbl_municipalities),
  phone: a.cad_phone,
  deliveryNotes: a.cad_delivery_notes,
  isMain: a.cad_is_main,
});

const toDto = (row) => {
  const type = identityDocumentTypeById(row.idt_id);
  const main = row.tbl_customer_addresses.find((a) => a.cad_is_main) ?? null;
  return {
    cusId: row.cus_id,
    idtId: row.idt_id,
    documentTypeKey: type?.key ?? null,
    documentTypeName: type?.name ?? null,
    documentNumber: row.cus_document_number,
    checkDigit: row.cus_check_digit,
    documentText: formatDocument(row.cus_document_number, row.cus_check_digit),
    personType: row.cus_person_type,
    personTypeName: PERSON_TYPE_NAMES[row.cus_person_type] ?? null,
    businessName: row.cus_business_name,
    tradeName: row.cus_trade_name,
    phone: row.cus_phone,
    email: row.cus_email,
    contactName: row.cus_contact_name,
    contactPhone: row.cus_contact_phone,
    notes: row.cus_notes,
    mainAddress: main ? toAddressDto(main) : null,
    staId: row.sta_id,
    statusName: STATUS_NAMES[row.sta_id],
    updatedAt: row.cus_update_at,
    updatedBy: row.cus_update_by,
    updatedByName: userFullName(row.updated_by_user),
  };
};

const toDetailDto = (row) => ({ ...toDto(row), addresses: row.tbl_customer_addresses.map(toAddressDto) });

/**
 * Filtros y orden del listado. Los usa el listado paginado y el reporte (DEC-027): no hay un segundo
 * camino de filtrado. Departamento y municipio buscan en cualquier dirección del cliente.
 */
export const customerListQuery = ({ staId, sortField, sortOrder, document, name, depId, munId, personType, cusId }) => {
  const text = typeof name === "string" ? name.trim() : "";
  const department = idFilter("dep_id", depId);
  const municipality = idFilter("mun_id", munId);
  const where = filtersWhere({ sta_id: { not: DELETED_STATUS } }, [
    containsFilter("cus_document_number", typeof document === "string" ? document.replaceAll(/[\s.-]/g, "") : document),
    text ? { OR: [{ cus_business_name: { contains: text } }, { cus_trade_name: { contains: text } }] } : null,
    department ? { tbl_customer_addresses: { some: { cad_active: true, tbl_municipalities: department } } } : null,
    municipality ? { tbl_customer_addresses: { some: { cad_active: true, ...municipality } } } : null,
    personType ? { cus_person_type: personType } : null,
    idFilter("cus_id", cusId),
  ]);
  return {
    where,
    whereWithStatus: staId ? { AND: [where, { sta_id: staId }] } : where,
    orderBy: resolveOrderBy(CUSTOMER_SORT_FIELDS, sortField, sortOrder, "businessName"),
  };
};

export const paginationCustomers = async ({ first, rows, page, limit, ...filters }) => {
  const { where, whereWithStatus, orderBy } = customerListQuery(filters);
  const [result, statusCounts] = await Promise.all([
    paginate(prisma.tbl_customers, { where: whereWithStatus, select: LIST_SELECT, orderBy }, { first, rows, page, limit }),
    countByStatus(prisma.tbl_customers, where),
  ]);
  return { ...result, results: result.results.map(toDto), statusCounts };
};

const LOCATION_SELECT = Object.freeze({
  cus_id: true,
  mun_id: true,
  tbl_municipalities: { select: { mun_name: true, dep_id: true, tbl_departments: { select: { dep_name: true } } } },
});

/** Direcciones de los clientes que cumplen `where`, como filas para locationFacets. */
const addressRows = async (where) => {
  const rows = await prisma.tbl_customer_addresses.findMany({ where: { cad_active: true, tbl_customers: where }, select: LOCATION_SELECT });
  return rows.map((row) => ({
    ownerId: row.cus_id,
    munId: row.mun_id,
    munName: row.tbl_municipalities.mun_name,
    depId: row.tbl_municipalities.dep_id,
    depName: row.tbl_municipalities.tbl_departments.dep_name,
  }));
};

/**
 * Opciones de los desplegables del listado (DEC-040): departamentos y municipios de las direcciones
 * de los clientes que dejan pasar los demás filtros, y tipos de persona, con su conteo de clientes.
 * El departamento se calcula sin el municipio (el municipio afina el departamento).
 */
export const getCustomerFilterOptions = async ({ first, rows, page, limit, sortField, sortOrder, ...filters }) => {
  const whereWithout = (keys) => customerListQuery(withoutFilters(filters, keys)).whereWithStatus;
  const [departmentRows, municipalityRows, personTypes] = await Promise.all([
    addressRows(whereWithout(["depId", "munId"])),
    addressRows(whereWithout(["munId"])),
    countBy(prisma.tbl_customers, whereWithout(["personType"]), "cus_person_type"),
  ]);
  return {
    ...locationFacets({ departmentRows, municipalityRows, depId: filters.depId, munId: filters.munId }),
    personType: facetOptions(personTypes, (key) => PERSON_TYPE_NAMES[key], filters.personType),
  };
};

// — Reporte (DEC-027): mismos filtros que el listado, sin paginar, con tope. —

const EXPORT_COLUMNS = Object.freeze([
  { header: "Tipo", key: "documentTypeKey", width: 6 },
  { header: "Documento", key: "documentText", width: 16 },
  { header: "Razón social", key: "businessName", width: 34, wrap: true },
  { header: "Nombre comercial", key: "tradeName", width: 24, wrap: true },
  { header: "Persona", key: "personTypeName", width: 10 },
  { header: "Teléfono", key: "phone", width: 14 },
  { header: "Correo", key: "email", width: 26 },
  { header: "Solicitante", key: "contactName", width: 22, wrap: true },
  { header: "Celular solicitante", key: "contactPhone", width: 14 },
  { header: "Dirección principal", key: "mainAddressText", width: 30, wrap: true },
  { header: "Municipio", key: "mainMunicipality", width: 16 },
  { header: "Departamento", key: "mainDepartment", width: 16 },
  { header: "Estado", key: "statusName", width: 10 },
]);

const toExportRow = (row) => {
  const dto = toDto(row);
  return {
    ...dto,
    mainAddressText: dto.mainAddress?.address ?? "",
    mainMunicipality: dto.mainAddress?.municipalityName ?? "",
    mainDepartment: dto.mainAddress?.departmentName ?? "",
  };
};

/** Los filtros del reporte en palabras, para el encabezado. */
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

export const exportCustomers = async ({ format, first, rows, page, limit, ...filters }) => {
  const { whereWithStatus, orderBy } = customerListQuery(filters);
  const found = await findExportRows(prisma.tbl_customers, { where: whereWithStatus, select: LIST_SELECT, orderBy });
  return renderExport({
    format,
    title: "Clientes",
    columns: EXPORT_COLUMNS,
    rows: found.map(toExportRow),
    filters: await describeFilters(filters),
  });
};

export const getCustomer = async (cusId) => {
  const row = await prisma.tbl_customers.findFirst({ where: { cus_id: cusId, sta_id: { not: DELETED_STATUS } }, select: DETAIL_SELECT });
  if (!row) throw notFound(MESSAGES.notFound);
  return toDetailDto(row);
};

/** Selector (DEC-018): solo activos, más includeId si no está eliminado; sin paginar, tope fijo. */
export const getCustomersSelect = async ({ includeId }) => {
  const rows = await prisma.tbl_customers.findMany({
    where: { OR: [{ sta_id: ACTIVE_STATUS }, ...(includeId ? [{ cus_id: includeId, sta_id: { not: DELETED_STATUS } }] : [])] },
    select: { cus_id: true, cus_document_number: true, cus_check_digit: true, cus_business_name: true, sta_id: true },
    orderBy: { cus_business_name: "asc" },
    take: MAX_ROWS,
  });
  return rows.map((row) => ({
    value: row.cus_id,
    label: `${formatDocument(row.cus_document_number, row.cus_check_digit)} · ${row.cus_business_name}`,
    staId: row.sta_id,
  }));
};

// — Guardado —

const assertDocumentAvailable = async (tx, data, exceptId) => {
  const duplicate = await tx.tbl_customers.findFirst({
    where: {
      idt_id: data.idt_id,
      cus_document_number: data.cus_document_number,
      sta_id: { not: DELETED_STATUS },
      ...(exceptId ? { cus_id: { not: exceptId } } : {}),
    },
    select: { cus_id: true },
  });
  if (duplicate) throw httpError(409, MESSAGES.duplicateDocument);
};

/** Toda dirección que viene con cad_id es del cliente. */
const assertOwnAddresses = (addresses, currentIds) => {
  const current = new Set(currentIds);
  if (addresses.some((a) => a.cadId && !current.has(a.cadId))) throw httpError(400, MESSAGES.foreignAddress);
};

/**
 * Sincroniza por cad_id: actualiza las que vienen con id, crea las nuevas y quita las ausentes. Una
 * dirección quitada que ya usa una venta se desactiva (la venta no puede perder su dirección); las
 * demás se borran (SPEC_VENTAS, "Dirección de entrega").
 */
const syncAddresses = async (tx, cusId, addresses, currentIds) => {
  const kept = new Set(addresses.filter((a) => a.cadId).map((a) => a.cadId));
  const removed = currentIds.filter((id) => !kept.has(id));
  if (removed.length) {
    const used = await tx.tbl_sales.findMany({ where: { cad_id: { in: removed } }, select: { cad_id: true }, distinct: ["cad_id"] });
    const usedIds = used.map((u) => u.cad_id);
    const toDelete = removed.filter((id) => !usedIds.includes(id));
    if (usedIds.length) {
      await tx.tbl_customer_addresses.updateMany({ where: { cus_id: cusId, cad_id: { in: usedIds } }, data: { cad_active: false, cad_is_main: false } });
    }
    if (toDelete.length) await tx.tbl_customer_addresses.deleteMany({ where: { cus_id: cusId, cad_id: { in: toDelete } } });
  }
  for (const address of addresses.filter((a) => a.cadId)) {
    await tx.tbl_customer_addresses.update({ where: { cad_id: address.cadId }, data: address.data });
  }
  const created = addresses.filter((a) => !a.cadId).map((a) => ({ ...a.data, cus_id: cusId }));
  if (created.length) await tx.tbl_customer_addresses.createMany({ data: created });
};

/** Vista auditable: columnas más las direcciones como texto. */
const auditView = (data, addresses) => ({ ...data, addresses: addressesText(addresses) });

const idempotencyTarget = {
  model: "tbl_customers",
  keyField: "cus_idempotency_key",
  hashField: "cus_idempotency_hash",
  ownerField: "cus_create_by",
  replay: (row) => ({ message: "Cliente creado.", cusId: row.cus_id }),
};

/** Crea (cusId 0 o ausente) o edita. `save` no toca el estado (DEC-020). */
export const saveCustomer = async ({ cusId, input, ctx, idempotencyKey }) => {
  const { data, addresses } = resolveCustomer(input);
  const addressData = addresses.map((a) => a.data);

  if (!cusId) {
    return runIdempotent({
      target: idempotencyTarget,
      key: idempotencyKey,
      ownerId: ctx.useId,
      payload: auditView(data, addressData),
      execute: (idempotencyData) =>
        withTransaction(async (tx) => {
          await assertMunicipalitiesExist(tx, addressData.map((a) => a.mun_id));
          await assertDocumentAvailable(tx, data);
          const created = await tx.tbl_customers.create({
            data: { ...data, ...idempotencyData, sta_id: ACTIVE_STATUS, cus_create_by: ctx.useId, cus_update_by: ctx.useId },
            select: { cus_id: true },
          });
          await syncAddresses(tx, created.cus_id, addresses, []);
          await writeAudit(tx, {
            entity: AUDIT_ENTITIES.CUSTOMER,
            recordId: created.cus_id,
            operation: AUDIT_OPERATIONS.CREATE,
            ctx,
            changes: diffFields({}, { ...auditView(data, addressData), sta_id: ACTIVE_STATUS }, AUDITED_FIELDS),
          });
          return { message: "Cliente creado.", cusId: created.cus_id };
        }),
    });
  }

  return withLockedTransaction(
    { CLIENTE: cusId },
    async (tx) => {
      const before = await tx.tbl_customers.findUnique({
        where: { cus_id: cusId },
        include: { tbl_customer_addresses: { where: { cad_active: true }, orderBy: { cad_order: "asc" } } },
      });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
      const currentIds = before.tbl_customer_addresses.map((a) => a.cad_id);
      assertOwnAddresses(addresses, currentIds);
      await assertMunicipalitiesExist(tx, addressData.map((a) => a.mun_id));
      await assertDocumentAvailable(tx, data, cusId);
      await tx.tbl_customers.update({ where: { cus_id: cusId }, data: { ...data, cus_update_by: ctx.useId } });
      await syncAddresses(tx, cusId, addresses, currentIds);
      const changes = diffFields(auditView(before, before.tbl_customer_addresses), auditView(data, addressData), AUDITED_FIELDS);
      if (changes.length) {
        await writeAudit(tx, { entity: AUDIT_ENTITIES.CUSTOMER, recordId: cusId, operation: AUDIT_OPERATIONS.UPDATE, ctx, changes });
      }
      return { message: "Cliente actualizado." };
    },
    { idempotent: true }
  );
};

export const changeStatusCustomer = ({ cusId, staId, ctx }) =>
  withLockedTransaction(
    { CLIENTE: cusId },
    async (tx) => {
      const before = await tx.tbl_customers.findUnique({ where: { cus_id: cusId } });
      if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
      if (before.sta_id === staId) return { message: "El cliente ya tenía ese estado." };
      await tx.tbl_customers.update({ where: { cus_id: cusId }, data: { sta_id: staId, cus_update_by: ctx.useId } });
      await writeAudit(tx, {
        entity: AUDIT_ENTITIES.CUSTOMER,
        recordId: cusId,
        operation: AUDIT_OPERATIONS.CHANGE_STATUS,
        ctx,
        changes: diffFields(before, { sta_id: staId }, AUDITED_FIELDS),
      });
      return { message: staId === ACTIVE_STATUS ? "Cliente activado." : "Cliente desactivado." };
    },
    { idempotent: true }
  );

/** Eliminación lógica con evidencia (DEC-006). Un cliente con ventas no se elimina: se desactiva. */
export const deleteCustomer = ({ cusId, ctx }) =>
  withLockedTransaction({ CLIENTE: cusId }, async (tx) => {
    const before = await tx.tbl_customers.findUnique({ where: { cus_id: cusId } });
    if (!before || before.sta_id === DELETED_STATUS) throw notFound(MESSAGES.notFound);
    const sales = await tx.tbl_sales.count({ where: { cus_id: cusId, sta_id: { not: DELETED_STATUS } } });
    if (sales > 0) throw httpError(409, MESSAGES.hasSales);
    await tx.tbl_customers.update({
      where: { cus_id: cusId },
      data: { sta_id: DELETED_STATUS, cus_delete_by: ctx.useId, cus_delete_at: new Date(), cus_update_by: ctx.useId },
    });
    await writeAudit(tx, {
      entity: AUDIT_ENTITIES.CUSTOMER,
      recordId: cusId,
      operation: AUDIT_OPERATIONS.DELETE,
      ctx,
      changes: diffFields(before, { sta_id: DELETED_STATUS }, AUDITED_FIELDS),
    });
    return { message: "Cliente eliminado." };
  });
