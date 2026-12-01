// Forma de los parámetros de los catálogos compartidos (ENDPOINT_STANDARD, paso 3).
import { query } from "express-validator";
import { requiredId } from "../../../common/utils/validation.utils.js";

export const getMunicipalitiesSchema = [requiredId(query, "depId", "El departamento")];
