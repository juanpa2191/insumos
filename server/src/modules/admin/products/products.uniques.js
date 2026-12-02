// Índices UNIQUE de tbl_products y de sus tablas auxiliares (DEC-036).
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: {
    uq_products_code_active: "Ya existe un producto con ese código.",
    uq_product_barcodes_code: "Ese código de barras ya es de otro producto.",
  },
  internal: ["uq_products_idempotency_key", "uq_product_ingredients_order", "uq_product_types_key"],
});
