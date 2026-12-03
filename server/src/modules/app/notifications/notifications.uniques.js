// Índices UNIQUE de las suscripciones push (DEC-036; DESGLOSE_NOTIFICACIONES_ETAPA_F, F1). Interno: el endpoint lo
// entrega el navegador y el guardado es un upsert por él; nunca lo escribe el usuario.
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({
  internal: ["uq_push_subscriptions_endpoint"],
});
