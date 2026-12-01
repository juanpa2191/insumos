// Índices UNIQUE de tbl_categories (DEC-036), con el mismo mensaje que el control del service.
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";
import { masterUniques } from "../../../common/services/master.service.js";
import { categoriesConfig } from "./categories.service.js";

export default defineUniques(masterUniques(categoriesConfig));
