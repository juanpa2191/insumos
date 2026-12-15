// Forma de cada campo de las facturas recibidas (ENDPOINT_STANDARD, paso 3). Las reglas del estado están en
// receivedInvoicesTerms.js.
import { body, query } from "express-validator";
import { idempotencyKeyRule, optionalText, paginationRules, requiredId } from "../../../common/utils/validation.utils.js";
import { MAIL_RESULTS, STATES } from "./receivedInvoicesTerms.js";

const dateRule = (field, message) =>
  body(field)
    .optional({ values: "falsy" })
    .isString()
    .withMessage(message)
    .trim()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage(message)
    .isISO8601({ strict: true })
    .withMessage(message);

export const paginationReceivedInvoicesSchema = [
  ...paginationRules(),
  optionalText("invoiceNumber", "La factura", 40),
  optionalText("supplier", "El proveedor", 100),
  dateRule("dateFrom", "La fecha desde no es válida."),
  dateRule("dateTo", "La fecha hasta no es válida."),
  body("state").optional({ values: "falsy" }).isIn(Object.values(STATES)).withMessage("Estado inválido."),
];

export const paginationInvoiceMailsSchema = [
  ...paginationRules(),
  body("result").optional({ values: "falsy" }).isIn(Object.values(MAIL_RESULTS)).withMessage("Resultado inválido."),
];

export const getReceivedInvoiceProposalSchema = [requiredId(query, "rinId", "La factura")];

// Las transiciones exigen siempre la clave (WORKFLOW_STANDARD, regla 6).
export const discardReceivedInvoiceSchema = [
  requiredId(body, "rinId", "La factura"),
  requiredId(body, "trrId", "El motivo"),
  optionalText("observation", "La observación", 500),
  idempotencyKeyRule(() => true),
];

export const reopenReceivedInvoiceSchema = [requiredId(body, "rinId", "La factura"), optionalText("observation", "La observación", 500), idempotencyKeyRule(() => true)];
