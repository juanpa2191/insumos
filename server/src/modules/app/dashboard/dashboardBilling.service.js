// Cuentas de cobro del tablero (DESGLOSE_TABLERO_TABS, tarea 3): cuántas hay emitidas con fecha de
// emisión en el periodo. Las anuladas y las eliminadas no cuentan. Solo lectura.
import { prisma } from "../../../common/configs/prismaClient.js";
import { DELETED_STATUS } from "../../../common/constants/status.constants.js";
import { DOCUMENT_TYPES, STATES } from "../../billing/documents/documentsTerms.js";
import { resolvePeriod } from "./dashboardTerms.js";

export const getBillingSummary = async ({ from, to }) => {
  const period = resolvePeriod({ from, to });
  const issuedCount = await prisma.tbl_billing_documents.count({
    where: {
      bdo_type: DOCUMENT_TYPES.CHARGE_ACCOUNT,
      bdo_state: STATES.ISSUED,
      sta_id: { not: DELETED_STATUS },
      bdo_issue_date: { gte: new Date(`${period.from}T00:00:00.000Z`), lte: new Date(`${period.to}T00:00:00.000Z`) },
    },
  });
  return { ...period, issuedCount };
};
