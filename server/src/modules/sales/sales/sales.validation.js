// Forma de cada campo de ventas (ENDPOINT_STANDARD, paso 3). Las reglas que dependen del producto, del
// lote o del estado están en salesTerms.js.
import { body, query } from "express-validator";
import {
  exportFormatRule,
  idempotencyKeyRule,
  isNewRecord,
  optionalProfitPercentRule,
  optionalText,
  paginationRules,
  requiredId,
  saveId,
} from "../../../common/utils/validation.utils.js";
import { MONEY_PATTERN } from "../../../common/utils/money.utils.js";
import { MAX_LINES, MAX_SERIALS_PER_LINE, STATES } from "./salesTerms.js";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const upper = (chain) => chain.customSanitizer((value) => (typeof value === "string" ? value.toUpperCase() : value));
const asText = (value) => (typeof value === "number" ? String(value) : value);
const isoDate = (chain, message) => chain.isString().withMessage(message).trim().matches(DATE_PATTERN).withMessage(message).isISO8601({ strict: true }).withMessage(message);

const listFilters = () => [
  optionalText("number", "El número", 20),
  body("cusId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("prdId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  upper(optionalText("lotNumber", "El lote", 40)),
  isoDate(body("dateFrom").optional({ values: "falsy" }), "La fecha desde no es válida."),
  isoDate(body("dateTo").optional({ values: "falsy" }), "La fecha hasta no es válida."),
  body("state").optional({ values: "falsy" }).isIn(Object.values(STATES)).withMessage("Estado inválido."),
];

export const paginationSalesSchema = [...paginationRules(), ...listFilters()];
export const saleFilterOptionsSchema = [...paginationRules(), ...listFilters()];
export const exportSalesSchema = [...paginationRules(), ...listFilters(), exportFormatRule()];

export const getSaleSchema = [requiredId(query, "salId", "La venta")];

export const getCustomerAddressesSchema = [requiredId(query, "cusId", "El cliente")];

export const getAvailableLotsSchema = [requiredId(query, "prdId", "El producto"), isoDate(query("date").optional({ values: "falsy" }), "La fecha no es válida.")];

export const searchSaleProductsSchema = [
  optionalText("search", "La búsqueda", 120, query),
  isoDate(query("date").optional({ values: "falsy" }), "La fecha no es válida."),
];

export const getLotSerialsSchema = [requiredId(query, "lotId", "El lote")];

export const saveSaleSchema = [
  saveId("salId"),
  requiredId(body, "cusId", "El cliente"),
  requiredId(body, "cadId", "La dirección de entrega"),
  isoDate(body("saleDate"), "La fecha de la venta es requerida."),
  optionalText("notes", "Las observaciones", 500),
  body("lines").isArray({ max: MAX_LINES }).withMessage(`Las líneas deben ser una lista de hasta ${MAX_LINES}.`),
  requiredId(body, "lines.*.prdId", "El producto de la línea"),
  body("lines.*.lotId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("El lote de la línea no es válido.").toInt(),
  body("lines.*.quantity").isInt({ min: 1, max: 1_000_000 }).withMessage("La cantidad debe ser un entero mayor que 0.").toInt(),
  body("lines.*.unitPrice")
    .customSanitizer(asText)
    .isString()
    .withMessage("El precio unitario es requerido.")
    .trim()
    .matches(MONEY_PATTERN)
    .withMessage("El precio unitario debe ser un número positivo con hasta 2 decimales, sin separador de miles."),
  body("lines.*.serIds").optional({ values: "null" }).isArray({ max: MAX_SERIALS_PER_LINE }).withMessage(`Hasta ${MAX_SERIALS_PER_LINE} seriales por línea.`),
  body("lines.*.serIds.*").isInt({ min: 1 }).withMessage("Serial inválido.").toInt(),
  body("lines.*.updateProductPrice").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("Actualizar el precio del producto debe ser sí o no.").toBoolean(),
  optionalProfitPercentRule("lines.*.profitPercent"),
  idempotencyKeyRule((req) => isNewRecord(req.body.salId)),
];

// Vista previa de importes: solo cantidades y precios.
export const calculateSaleSchema = [
  body("lines").isArray({ max: MAX_LINES }).withMessage(`Las líneas deben ser una lista de hasta ${MAX_LINES}.`),
  body("lines.*.quantity").isInt({ min: 0, max: 1_000_000 }).withMessage("La cantidad debe ser un entero.").toInt(),
  body("lines.*.unitPrice").customSanitizer(asText).isString().trim().matches(MONEY_PATTERN).withMessage("Precio inválido."),
];

export const deleteSaleSchema = [requiredId(body, "salId", "La venta")];

// Las transiciones exigen siempre la clave (WORKFLOW_STANDARD, regla 6).
export const dispatchSaleSchema = [requiredId(body, "salId", "La venta"), idempotencyKeyRule(() => true)];

export const cancelSaleSchema = [
  requiredId(body, "salId", "La venta"),
  requiredId(body, "trrId", "El motivo de la anulación"),
  optionalText("observation", "La observación", 500),
  idempotencyKeyRule(() => true),
];
