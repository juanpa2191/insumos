// Lo pagado de una compra, leído dentro de la transacción de quien la cambia o la paga, con la COMPRA
// bloqueada (docs/specs/SPEC_PAGOS_PROVEEDORES.md, "Protección de la compra"). Lo usan
// supplierPayments.service.js y purchases.service.js: no importa a ninguno de los dos.
import { formatMoneyText } from "../../../common/services/export.service.js";
import { httpError } from "../../../common/utils/httpError.utils.js";
import { moneyText, sumMoney, toMoney } from "../../../common/utils/money.utils.js";
import { paymentNumber, STATES } from "./supplierPaymentsTerms.js";

const livePayments = (tx, purIds) =>
  tx.tbl_supplier_payment_invoices.findMany({
    where: { pur_id: { in: purIds }, tbl_supplier_payments: { spm_state: STATES.REGISTERED } },
    select: { pur_id: true, spm_id: true, spi_amount: true },
    orderBy: { spm_id: "asc" },
  });

/** Map compra → lo pagado con pagos vigentes (Decimal). */
export const paidByPurchase = async (tx, purIds) => {
  const paid = new Map();
  for (const row of await livePayments(tx, purIds)) paid.set(row.pur_id, sumMoney([paid.get(row.pur_id) ?? "0", row.spi_amount]));
  return paid;
};

const numbersOf = (rows) => rows.map((row) => paymentNumber(row.spm_id)).join(", ");

/** Una compra con pagos vigentes no se anula ni se elimina (INV-G2). */
export const assertNoPayments = async (tx, purId) => {
  const rows = await livePayments(tx, [purId]);
  if (rows.length) throw httpError(409, `La compra tiene pagos registrados (${numbersOf(rows)}): anúlalos primero en Pagos a proveedores.`);
};

/** Un borrador con pagos vigentes conserva su proveedor y su total cubre lo pagado (INV-G2). */
export const assertPaymentsFit = async (tx, { purId, supplierChanged, total }) => {
  const rows = await livePayments(tx, [purId]);
  if (!rows.length) return;
  if (supplierChanged) throw httpError(409, `La compra tiene pagos registrados (${numbersOf(rows)}): no se puede cambiar el proveedor.`);
  const paid = sumMoney(rows.map((row) => row.spi_amount));
  if (toMoney(total).lessThan(paid)) throw httpError(409, `La compra ya tiene pagos por $${formatMoneyText(moneyText(paid))}: su total no puede ser menor.`);
};
