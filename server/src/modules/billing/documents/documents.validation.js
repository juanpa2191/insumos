// Forma de cada campo de los documentos de cobro (ENDPOINT_STANDARD, paso 3). Las reglas de estado y de
// la venta están en documentsTerms.js y en el service.
import { body, query } from "express-validator";
import { idempotencyKeyRule, optionalText, paginationRules, requiredId } from "../../../common/utils/validation.utils.js";
import { STATES } from "./documentsTerms.js";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const isoDate = (chain, message) => chain.isString().withMessage(message).trim().matches(DATE_PATTERN).withMessage(message).isISO8601({ strict: true }).withMessage(message);

const listFilters = () => [
  optionalText("number", "El número", 20),
  body("cusId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  isoDate(body("dateFrom").optional({ values: "falsy" }), "La fecha desde no es válida."),
  isoDate(body("dateTo").optional({ values: "falsy" }), "La fecha hasta no es válida."),
  body("state").optional({ values: "falsy" }).isIn(Object.values(STATES)).withMessage("Estado inválido."),
];

export const paginationDocumentsSchema = [...paginationRules(), ...listFilters()];

export const getDocumentSchema = [requiredId(query, "bdoId", "La cuenta de cobro")];

export const issueChargeAccountSchema = [requiredId(body, "salId", "La venta"), idempotencyKeyRule(() => true)];

export const cancelDocumentSchema = [
  requiredId(body, "bdoId", "La cuenta de cobro"),
  requiredId(body, "trrId", "El motivo de la anulación"),
  optionalText("observation", "La observación", 500),
  idempotencyKeyRule(() => true),
];
