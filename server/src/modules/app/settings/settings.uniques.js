// Índices UNIQUE de tbl_settings (DEC-036). La clave la crea una migración: nunca la escribe el usuario.
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";

export default defineUniques({ internal: ["uq_settings_key"] });
