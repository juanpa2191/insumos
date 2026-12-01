// Índices UNIQUE de tbl_suppliers (DEC-036).
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: { uq_suppliers_document_active: "Ya existe un proveedor con ese tipo y número de documento." },
  internal: ["uq_suppliers_idempotency_key"],
});
