// Índices UNIQUE de tbl_customers y de los catálogos de semilla que usa (DEC-036).
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: { uq_customers_document_active: "Ya existe un cliente con ese tipo y número de documento." },
  internal: ["uq_customers_idempotency_key", "uq_identity_document_types_key", "uq_departments_code", "uq_municipalities_code"],
});
