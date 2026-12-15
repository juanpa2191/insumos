// Forma de cada campo de los pagos a proveedores (ENDPOINT_STANDARD, paso 3). Las reglas del pago están en
// supplierPaymentsTerms.js.
import { body, query } from "express-validator";
import { MONEY_PATTERN } from "../../../common/utils/money.utils.js";
import { exportFormatRule, idempotencyKeyRule, optionalText, paginationRules, queryId, requiredId } from "../../../common/utils/validation.utils.js";
import { MAX_INVOICES, METHODS, PAYMENT_STATES, STATES } from "./supplierPaymentsTerms.js";

const asText = (value) => (typeof value === "number" ? String(value) : value);

const isoDate = (chain, message) =>
  chain
    .isString()
    .withMessage(message)
    .trim()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage(message)
    .isISO8601({ strict: true })
    .withMessage(message);

const optionalId = (field, message) => body(field).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(message).toInt();
const optionalOneOf = (field, values, message) => body(field).optional({ values: "falsy" }).isIn(values).withMessage(message);

export const paginationPayableInvoicesSchema = [
  ...paginationRules(),
  optionalText("number", "El número de compra", 20),
  optionalText("invoiceNumber", "La factura", 40),
  optionalId("supId", "El proveedor no es válido."),
  optionalOneOf("paymentState", Object.values(PAYMENT_STATES), "Estado de pago inválido."),
];

export const paginationSupplierBalancesSchema = [...paginationRules(), optionalText("supplier", "El proveedor", 100)];

const paymentFilters = [
  optionalText("number", "El número de pago", 20),
  optionalText("reference", "El comprobante", 60),
  optionalText("invoiceNumber", "La factura", 40),
  optionalId("supId", "El proveedor no es válido."),
  optionalOneOf("method", Object.values(METHODS), "Medio de pago inválido."),
  optionalOneOf("support", ["WITH", "WITHOUT"], "Filtro de soporte inválido."),
  isoDate(body("dateFrom").optional({ values: "falsy" }), "La fecha desde no es válida."),
  isoDate(body("dateTo").optional({ values: "falsy" }), "La fecha hasta no es válida."),
  optionalOneOf("state", Object.values(STATES), "Estado inválido."),
];

export const paginationSupplierPaymentsSchema = [...paginationRules(), ...paymentFilters];
export const exportSupplierPaymentsSchema = [...paginationRules(), ...paymentFilters, exportFormatRule()];

export const getInvoicePaymentsSchema = [queryId("purId", "La factura")];
export const getOpenInvoicesSchema = [queryId("supId", "El proveedor")];
export const getSupplierPaymentSchema = [queryId("spmId", "El pago")];

const invoicesRule = body("invoices").isArray({ max: MAX_INVOICES }).withMessage(`Un pago admite hasta ${MAX_INVOICES} facturas.`);

// Vista previa del total: un valor a medio escribir llega vacío.
export const calculateSupplierPaymentSchema = [
  invoicesRule,
  body("invoices.*.amount").optional({ values: "falsy" }).customSanitizer(asText).isString().trim().matches(MONEY_PATTERN).withMessage("Valor inválido."),
];

const AMOUNT_MESSAGE = "El valor de cada factura debe ser un número con hasta 2 decimales.";

export const saveSupplierPaymentSchema = [
  requiredId(body, "supId", "El proveedor"),
  isoDate(body("date"), "La fecha del pago es requerida."),
  body("method").isIn(Object.values(METHODS)).withMessage("Elige el medio de pago."),
  optionalText("reference", "El número del comprobante", 60),
  optionalText("notes", "Las observaciones", 500),
  invoicesRule,
  body("invoices.*.purId").isInt({ min: 1 }).withMessage("Una factura del pago no es válida.").toInt(),
  body("invoices.*.amount").customSanitizer(asText).isString().withMessage(AMOUNT_MESSAGE).trim().matches(MONEY_PATTERN).withMessage(AMOUNT_MESSAGE),
  idempotencyKeyRule(() => true),
];

export const cancelSupplierPaymentSchema = [
  requiredId(body, "spmId", "El pago"),
  requiredId(body, "trrId", "El motivo de la anulación"),
  optionalText("observation", "La observación", 500),
  idempotencyKeyRule(() => true),
];

// El archivo va en el cuerpo, en binario: lo valida el service por su firma.
export const uploadPaymentAttachmentSchema = [
  queryId("spmId", "El pago"),
  optionalText("name", "El nombre del archivo", 255, query),
  idempotencyKeyRule(() => true),
];
export const getPaymentAttachmentSchema = [queryId("spfId", "El soporte")];
export const deletePaymentAttachmentSchema = [requiredId(body, "spfId", "El soporte")];
