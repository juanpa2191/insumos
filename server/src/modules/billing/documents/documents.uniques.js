// Índices UNIQUE de los documentos de cobro (DEC-036).
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: {
    // Dos emisiones a la vez de la misma venta: la segunda choca aquí (INV-B1).
    uq_billing_documents_active_sale: "La venta ya tiene una cuenta de cobro vigente.",
    // Respaldo del consecutivo (INV-B2): la emisión toma el número bajo bloqueo, así que no debería ocurrir.
    uq_billing_documents_number: "Ese número de cuenta de cobro ya se usó. Intenta de nuevo.",
  },
  // Un serial no se repite en la misma línea de nota (DESGLOSE_COBRO_ETAPA2, N4): el service lo valida antes.
  internal: ["uq_billing_document_lines_order", "uq_billing_document_history_idempotency_key", "uq_billing_line_serials_serial"],
});
