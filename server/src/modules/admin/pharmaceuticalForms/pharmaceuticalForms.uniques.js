// Índices UNIQUE de tbl_pharmaceutical_forms (DEC-036), con el mismo mensaje que el control del service.
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";
import { masterUniques } from "../../../common/services/master.service.js";
import { pharmaceuticalFormsConfig } from "./pharmaceuticalForms.service.js";

export default defineUniques(masterUniques(pharmaceuticalFormsConfig));
