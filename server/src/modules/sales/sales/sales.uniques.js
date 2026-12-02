// Índices UNIQUE de ventas (DEC-036). Ninguno tiene mensaje para el usuario: las guardas del service
// responden antes (existencia, estado, lote).
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: {},
  internal: ["uq_sales_idempotency_key", "uq_sale_lines_order", "uq_sale_line_serials_serial", "uq_sale_status_history_idempotency_key"],
});
