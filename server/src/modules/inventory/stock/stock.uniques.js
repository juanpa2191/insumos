// Índices UNIQUE del inventario (DEC-036). Los lotes los crea la confirmación bajo el bloqueo del
// producto, así que su UNIQUE es una red de seguridad (INV-I2).
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  messages: {
    uq_inventory_lots_product_number: "Ese lote de ese producto ya existe.",
    uq_inventory_serials_active: "Ese serial de ese producto ya está en el inventario.",
  },
});
