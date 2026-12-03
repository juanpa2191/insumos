// Forma de los filtros de existencias (ENDPOINT_STANDARD, paso 3).
import { body, query } from "express-validator";
import { exportFormatRule, optionalText, paginationRules, requiredId } from "../../../common/utils/validation.utils.js";
import { EXPIRY_STATES, LEVEL_FILTERS, STOCK_FILTERS } from "./stock.service.js";

const listFilters = () => [
  optionalText("product", "El producto", 120),
  body("prdId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("ptyId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("catId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("expiry").optional({ values: "falsy" }).isIn(Object.values(EXPIRY_STATES)).withMessage("Vencimiento inválido."),
  body("stock").optional({ values: "falsy" }).isIn(Object.values(STOCK_FILTERS)).withMessage("Existencia inválida."),
  body("level").optional({ values: "falsy" }).isIn(Object.values(LEVEL_FILTERS)).withMessage("Filtro de mínimo inválido."),
];

export const paginationStockSchema = [...paginationRules(), ...listFilters()];
export const stockFilterOptionsSchema = [...paginationRules(), ...listFilters()];
export const exportStockSchema = [...paginationRules(), ...listFilters(), exportFormatRule()];
export const getLotMovementsSchema = [requiredId(query, "lotId", "El lote")];
