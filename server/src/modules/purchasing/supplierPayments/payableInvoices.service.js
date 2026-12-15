// Facturas de compra con lo pagado y su saldo, y lo que se debe por proveedor (docs/specs/SPEC_PAGOS_PROVEEDORES.md).
// Solo lectura. El saldo se calcula con los pagos vigentes: las sumas van en MySQL con $queryRaw de plantilla
// (DEC-001); los valores viajan como parámetros y el orden sale de una lista blanca.
import { Prisma } from "@prisma/client";
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { formatDocument } from "../../../common/utils/identityDocument.utils.js";
import { moneyText } from "../../../common/utils/money.utils.js";
import { pageResponse, resolvePagination } from "../../../common/utils/pagination.utils.js";
import { parsePurchaseNumber, purchaseNumber, STATE_NAMES as PURCHASE_STATE_NAMES, STATES as PURCHASE_STATES } from "../purchases/purchasesTerms.js";
import { invoiceBalance, PAYMENT_STATES, STATES } from "./supplierPaymentsTerms.js";

export const OPEN_INVOICES_LIMIT = 200;

const PAID = Prisma.sql`COALESCE(q.paid, 0)`;
const BALANCE = Prisma.sql`(pu.pur_total - ${PAID})`;

/** Compras vivas con su proveedor y lo pagado (`q`). */
const PAYABLES = Prisma.sql`
  FROM tbl_purchases pu
  JOIN tbl_suppliers su ON su.sup_id = pu.sup_id
  LEFT JOIN (
    SELECT i.pur_id, SUM(i.spi_amount) AS paid, MAX(p.spm_date) AS last_date, COUNT(*) AS payments
    FROM tbl_supplier_payment_invoices i
    JOIN tbl_supplier_payments p ON p.spm_id = i.spm_id AND p.spm_state = ${STATES.REGISTERED}
    GROUP BY i.pur_id
  ) q ON q.pur_id = pu.pur_id
  WHERE pu.sta_id <> ${DELETED_STATUS} AND pu.pur_state <> ${PURCHASE_STATES.CANCELLED}`;

const COLUMNS = Prisma.sql`pu.pur_id, pu.sup_id, pu.pur_invoice_number, pu.pur_state, pu.pur_total, su.sup_business_name,
  ${PAID} AS paid, DATE_FORMAT(q.last_date, '%Y-%m-%d') AS last_date, COALESCE(q.payments, 0) AS payments`;

// Los mismos tres estados de invoiceBalance, para filtrar y contar.
const STATE_CONDITIONS = Object.freeze({
  [PAYMENT_STATES.PENDING]: Prisma.sql`(${BALANCE} > 0 AND ${PAID} = 0)`,
  [PAYMENT_STATES.PARTIAL]: Prisma.sql`(${BALANCE} > 0 AND ${PAID} > 0)`,
  [PAYMENT_STATES.PAID]: Prisma.sql`(${BALANCE} <= 0)`,
});

const DIRECTIONS = Object.freeze({ asc: Prisma.sql`ASC`, desc: Prisma.sql`DESC` });
const directionOf = (sortOrder) => DIRECTIONS[Number(sortOrder) === 1 ? "asc" : "desc"];

const INVOICE_SORT = Object.freeze({
  number: (dir) => Prisma.sql`pu.pur_id ${dir}`,
  supplier: (dir) => Prisma.sql`su.sup_business_name ${dir}, pu.pur_id DESC`,
  total: (dir) => Prisma.sql`pu.pur_total ${dir}, pu.pur_id DESC`,
  balance: (dir) => Prisma.sql`${BALANCE} ${dir}, pu.pur_id DESC`,
});

const SUPPLIER_SORT = Object.freeze({
  supplier: (dir) => Prisma.sql`su.sup_business_name ${dir}, su.sup_id`,
  balance: (dir) => Prisma.sql`balance ${dir}, su.sup_id`,
});

/** Texto para LIKE: lo que escribe el usuario no es un comodín. */
const likeText = (value) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

const andAll = (conditions) => {
  const used = conditions.filter(Boolean);
  return used.length ? Prisma.sql` AND ${Prisma.join(used, " AND ")}` : Prisma.empty;
};

const invoiceFilters = ({ number, invoiceNumber, supId }) =>
  andAll([
    number ? Prisma.sql`pu.pur_id = ${parsePurchaseNumber(number) ?? 0}` : null,
    invoiceNumber ? Prisma.sql`pu.pur_invoice_number LIKE ${likeText(invoiceNumber)}` : null,
    supId ? Prisma.sql`pu.sup_id = ${supId}` : null,
  ]);

const countOf = (value) => Number.parseInt(String(value ?? 0), 10);

const invoiceDto = (row) => ({
  purId: row.pur_id,
  number: purchaseNumber(row.pur_id),
  supId: row.sup_id,
  supplierName: row.sup_business_name,
  invoiceNumber: row.pur_invoice_number,
  purchaseState: row.pur_state,
  purchaseStateName: PURCHASE_STATE_NAMES[row.pur_state],
  total: moneyText(row.pur_total),
  ...invoiceBalance(row.pur_total, row.paid),
  lastPaymentDate: row.last_date ?? null,
  paymentCount: countOf(row.payments),
});

/** Facturas con su estado de pago; los conteos y el total por pagar son de los mismos filtros, sin la pestaña. */
export const paginationPayableInvoices = async ({ paymentState, sortField, sortOrder, first, rows, page, limit, ...filters }) => {
  const where = invoiceFilters(filters);
  const scoped = paymentState ? Prisma.sql`${where} AND ${STATE_CONDITIONS[paymentState]}` : where;
  const { skip, take, page: current } = resolvePagination({ first, rows, page, limit });
  const orderBy = (INVOICE_SORT[sortField] ?? INVOICE_SORT.number)(directionOf(sortOrder));
  const [found, [counts]] = await Promise.all([
    prisma.$queryRaw`SELECT ${COLUMNS} ${PAYABLES}${scoped} ORDER BY ${orderBy} LIMIT ${take} OFFSET ${skip}`,
    prisma.$queryRaw`
      SELECT COUNT(*) AS invoices,
        SUM(${STATE_CONDITIONS.PENDING}) AS pending, SUM(${STATE_CONDITIONS.PARTIAL}) AS partial_count, SUM(${STATE_CONDITIONS.PAID}) AS paid_count,
        COALESCE(SUM(GREATEST(${BALANCE}, 0)), 0) AS balance
      ${PAYABLES}${where}`,
  ]);
  const stateCounts = {
    [PAYMENT_STATES.PENDING]: countOf(counts.pending),
    [PAYMENT_STATES.PARTIAL]: countOf(counts.partial_count),
    [PAYMENT_STATES.PAID]: countOf(counts.paid_count),
  };
  const total = paymentState ? stateCounts[paymentState] : countOf(counts.invoices);
  return { ...pageResponse(found.map(invoiceDto), total, { page: current, take }), stateCounts, balance: moneyText(counts.balance) };
};

const supplierDto = (row) => ({
  supId: row.sup_id,
  name: row.sup_business_name,
  document: formatDocument(row.sup_document_number, row.sup_check_digit),
  openInvoices: countOf(row.open_invoices),
  balance: moneyText(row.balance),
});

const SUPPLIER_COLUMNS = Prisma.sql`su.sup_id, su.sup_business_name, su.sup_document_number, su.sup_check_digit,
  SUM(${BALANCE} > 0) AS open_invoices, SUM(GREATEST(${BALANCE}, 0)) AS balance`;
const SUPPLIER_GROUP = Prisma.sql`GROUP BY su.sup_id, su.sup_business_name, su.sup_document_number, su.sup_check_digit`;

/** Lo que se debe a cada proveedor: solo los que tienen saldo. */
export const paginationSupplierBalances = async ({ supplier, sortField, sortOrder, first, rows, page, limit }) => {
  const where = andAll([Prisma.sql`${BALANCE} > 0`, supplier ? Prisma.sql`su.sup_business_name LIKE ${likeText(supplier)}` : null]);
  const { skip, take, page: current } = resolvePagination({ first, rows, page, limit });
  const orderBy = (SUPPLIER_SORT[sortField] ?? SUPPLIER_SORT.balance)(directionOf(sortOrder));
  const [found, [counts]] = await Promise.all([
    prisma.$queryRaw`SELECT ${SUPPLIER_COLUMNS} ${PAYABLES}${where} ${SUPPLIER_GROUP} ORDER BY ${orderBy} LIMIT ${take} OFFSET ${skip}`,
    prisma.$queryRaw`SELECT COUNT(DISTINCT pu.sup_id) AS suppliers, COALESCE(SUM(${BALANCE}), 0) AS balance ${PAYABLES}${where}`,
  ]);
  const total = countOf(counts.suppliers);
  return { ...pageResponse(found.map(supplierDto), total, { page: current, take }), balance: moneyText(counts.balance) };
};

/** Proveedores con compras, por nombre, con su saldo: el filtro los usa todos; el formulario, los que tienen saldo. */
export const getPayableSuppliers = async () =>
  (await prisma.$queryRaw`SELECT ${SUPPLIER_COLUMNS} ${PAYABLES} ${SUPPLIER_GROUP} ORDER BY su.sup_business_name, su.sup_id`).map(supplierDto);

/** Facturas con saldo de un proveedor, la más antigua primero. `hasMore`: hay más de las que se muestran. */
export const getOpenInvoices = async ({ supId }) => {
  const found = await prisma.$queryRaw`
    SELECT ${COLUMNS} ${PAYABLES} AND pu.sup_id = ${supId} AND ${BALANCE} > 0 ORDER BY pu.pur_id LIMIT ${OPEN_INVOICES_LIMIT + 1}`;
  return { results: found.slice(0, OPEN_INVOICES_LIMIT).map(invoiceDto), hasMore: found.length > OPEN_INVOICES_LIMIT };
};
