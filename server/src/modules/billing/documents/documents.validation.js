// Forma de cada campo de los documentos de cobro (ENDPOINT_STANDARD, paso 3). Las reglas de estado, de
// la venta y de la cuenta están en documentsTerms.js y en el service.
import { body, query } from "express-validator";
import { idempotencyKeyRule, isNewRecord, optionalText, paginationRules, requiredId } from "../../../common/utils/validation.utils.js";
import { MONEY_PATTERN } from "../../../common/utils/money.utils.js";
import { CREDIT_KINDS, DOCUMENT_TYPES, MAX_EMAIL_RECIPIENTS, MAX_NOTE_LINES, NOTE_TYPES, STATES } from "./documentsTerms.js";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const isoDate = (chain, message) => chain.isString().withMessage(message).trim().matches(DATE_PATTERN).withMessage(message).isISO8601({ strict: true }).withMessage(message);

const listFilters = () => [
  optionalText("number", "El número", 20),
  body("cusId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("parentId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  isoDate(body("dateFrom").optional({ values: "falsy" }), "La fecha desde no es válida."),
  isoDate(body("dateTo").optional({ values: "falsy" }), "La fecha hasta no es válida."),
  body("state").optional({ values: "falsy" }).isIn(Object.values(STATES)).withMessage("Estado inválido."),
  body("type").optional({ values: "falsy" }).isIn(Object.values(DOCUMENT_TYPES)).withMessage("Tipo de documento inválido."),
];

export const paginationDocumentsSchema = [...paginationRules(), ...listFilters()];

export const getDocumentSchema = [requiredId(query, "bdoId", "El documento")];

export const getCancelReasonsSchema = [query("type").optional({ values: "falsy" }).isIn(Object.values(DOCUMENT_TYPES)).withMessage("Tipo de documento inválido.")];

export const getNoteReasonsSchema = [query("type").isIn(NOTE_TYPES).withMessage("Tipo de nota inválido.")];

export const issueChargeAccountSchema = [requiredId(body, "salId", "La venta"), idempotencyKeyRule(() => true)];

export const cancelDocumentSchema = [
  requiredId(body, "bdoId", "El documento"),
  requiredId(body, "trrId", "El motivo de la anulación"),
  optionalText("observation", "La observación", 500),
  idempotencyKeyRule(() => true),
];

// — Notas (DESGLOSE_COBRO_ETAPA2) —

const CONCEPT_MIN = 3;
const CONCEPT_MAX = 300;
const MAX_QUANTITY = 1_000_000;

const isPositiveInt = (value, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(value) && value >= 1 && value <= max;

/** Forma de una línea de devolución: { sllId, quantity, restock?, serIds? }. */
const assertReturnLine = (line) => {
  if (!isPositiveInt(line?.sllId)) throw new Error("Elige la línea de la cuenta a devolver.");
  if (!isPositiveInt(line.quantity, MAX_QUANTITY)) throw new Error("La cantidad a devolver debe ser un entero mayor que 0.");
  if (line.restock !== undefined && typeof line.restock !== "boolean") throw new Error("Indica si lo devuelto vuelve a existencias.");
  if (line.serIds !== undefined && (!Array.isArray(line.serIds) || !line.serIds.every((id) => isPositiveInt(id)))) throw new Error("Seriales inválidos.");
};

/** Forma de un concepto: { concept, amount }. */
const assertConceptLine = (line) => {
  const concept = typeof line?.concept === "string" ? line.concept.trim() : "";
  if (concept.length < CONCEPT_MIN || concept.length > CONCEPT_MAX) throw new Error(`Cada concepto debe tener entre ${CONCEPT_MIN} y ${CONCEPT_MAX} caracteres.`);
  if (!MONEY_PATTERN.test(String(line.amount ?? ""))) throw new Error("El valor de cada concepto debe ser un número con hasta 2 decimales.");
};

/** Conceptos (solo valor o débito) o devoluciones, según la clase: la forma de cada línea. */
const noteLinesShape = (lines, { req }) => {
  const isReturn = req.body.type === DOCUMENT_TYPES.CREDIT_NOTE && req.body.creditKind === CREDIT_KINDS.RETURN;
  for (const line of lines) (isReturn ? assertReturnLine : assertConceptLine)(line);
  return true;
};

export const saveNoteSchema = [
  body("bdoId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  requiredId(body, "parentId", "La cuenta de cobro"),
  body("type").isIn(NOTE_TYPES).withMessage("Elige si es nota crédito o débito."),
  body("creditKind").optional({ values: "null" }).isIn(Object.values(CREDIT_KINDS)).withMessage("Clase de nota crédito inválida."),
  requiredId(body, "trrId", "El motivo de la nota"),
  optionalText("observation", "La observación", 500),
  body("lines").isArray({ min: 1, max: MAX_NOTE_LINES }).withMessage(`La nota lleva de 1 a ${MAX_NOTE_LINES} líneas.`).bail().custom(noteLinesShape),
  idempotencyKeyRule((req) => isNewRecord(req.body.bdoId)),
];

export const noteIdSchema = [requiredId(body, "bdoId", "La nota")];

export const issueNoteSchema = [requiredId(body, "bdoId", "La nota"), idempotencyKeyRule(() => true)];

// Envío por correo (DESGLOSE_CORREO_ETAPA_B, B3): de 1 a 3 correos válidos, sin repetir.
export const sendDocumentEmailSchema = [
  requiredId(body, "bdoId", "La cuenta de cobro"),
  body("to")
    .isArray({ min: 1, max: MAX_EMAIL_RECIPIENTS })
    .withMessage(`Escribe de 1 a ${MAX_EMAIL_RECIPIENTS} correos de destino.`)
    .bail()
    .custom((list) => new Set(list.map((v) => String(v).trim().toLowerCase())).size === list.length)
    .withMessage("Hay un correo repetido."),
  body("to.*").isString().trim().isEmail().withMessage("Hay un correo inválido.").isLength({ max: 120 }).withMessage("Cada correo admite hasta 120 caracteres."),
  body("copyCompany").optional().isBoolean({ strict: true }).withMessage("La copia a la empresa debe ser sí o no.").toBoolean(),
  idempotencyKeyRule(() => true),
];
