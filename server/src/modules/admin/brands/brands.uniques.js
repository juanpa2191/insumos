// Índices UNIQUE de tbl_brands (DEC-036), con el mismo mensaje que el control del service.
import { defineUniques } from "../../../common/constants/uniqueConstraints.constants.js";
import { masterUniques } from "../../../common/services/master.service.js";
import { brandsConfig } from "./brands.service.js";

export default defineUniques(masterUniques(brandsConfig));
