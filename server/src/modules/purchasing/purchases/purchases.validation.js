// Forma de cada campo de compras (ENDPOINT_STANDARD, paso 3). Las reglas que dependen del producto o
// del estado están en purchasesTerms.js.
import { body, query } from "express-validator";
import {
  exportFormatRule,
  idempotencyKeyRule,
  isNewRecord,
  optionalMoneyRule,
  optionalProfitPercentRule,
  optionalText,
  paginationRules,
  requiredId,
  saveId,
} from "../../../common/utils/validation.utils.js";
import { MONEY_PATTERN, PERCENT_PATTERN } from "../../../common/utils/money.utils.js";
import { MAX_LINES, MAX_SERIALS_PER_LINE, STATES } from "./purchasesTerms.js";

// Número de factura con su prefijo, tal como viene: FV-001, FAV-452135 (SPEC_COMPRAS, decisión 9).
const INVOICE_PATTERN = /^[A-Z0-9][A-Z0-9\-/.]*$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOT_PATTERN = /^[A-Z0-9][A-Z0-9\-/. ]*$/;

const upper = (chain) => chain.customSanitizer((value) => (typeof value === "string" ? value.toUpperCase() : value));
const asText = (value) => (typeof value === "number" ? String(value) : value);
const isoDate = (chain, message) => chain.isString().withMessage(message).trim().matches(DATE_PATTERN).withMessage(message).isISO8601({ strict: true }).withMessage(message);

const listFilters = () => [
  optionalText("number", "El número", 20),
  upper(optionalText("invoiceNumber", "La factura", 40)),
  body("supId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("prdId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  isoDate(body("dateFrom").optional({ values: "falsy" }), "La fecha desde no es válida."),
  isoDate(body("dateTo").optional({ values: "falsy" }), "La fecha hasta no es válida."),
  body("state").optional({ values: "falsy" }).isIn(Object.values(STATES)).withMessage("Estado inválido."),
];

export const paginationPurchasesSchema = [...paginationRules(), ...listFilters()];
export const purchaseFilterOptionsSchema = [...paginationRules(), ...listFilters()];
export const exportPurchasesSchema = [...paginationRules(), ...listFilters(), exportFormatRule()];

export const getPurchaseSchema = [requiredId(query, "purId", "La compra")];

export const getProductLotsSchema = [requiredId(query, "prdId", "El producto")];

export const getSupplierProductCostSchema = [requiredId(query, "supId", "El proveedor"), requiredId(query, "prdId", "El producto")];

export const savePurchaseSchema = [
  saveId("purId"),
  requiredId(body, "supId", "El proveedor"),
  upper(
    body("invoiceNumber")
      .isString()
      .withMessage("El número de factura es requerido.")
      .trim()
      .notEmpty()
      .withMessage("El número de factura es requerido.")
      .isLength({ max: 40 })
      .withMessage("El número de factura admite hasta 40 caracteres.")
  )
    .matches(INVOICE_PATTERN)
    .withMessage("El número de factura admite letras, números y - / . (por ejemplo FV-001)."),
  isoDate(body("invoiceDate"), "La fecha de la factura es requerida."),
  optionalText("notes", "Las observaciones", 500),
  body("lines").isArray({ max: MAX_LINES }).withMessage(`Las líneas deben ser una lista de hasta ${MAX_LINES}.`),
  requiredId(body, "lines.*.prdId", "El producto de la línea"),
  body("lines.*.quantity").isInt({ min: 1, max: 1_000_000 }).withMessage("La cantidad debe ser un entero mayor que 0.").toInt(),
  body("lines.*.unitCost").customSanitizer(asText).isString().withMessage("El costo unitario es requerido.").trim().matches(MONEY_PATTERN).withMessage("El costo unitario debe ser un número positivo con hasta 2 decimales, sin separador de miles."),
  body("lines.*.vatRate").optional({ values: "null" }).customSanitizer(asText).isString().trim().matches(PERCENT_PATTERN).withMessage("La tarifa de IVA debe ser un número con hasta 2 decimales."),
  optionalMoneyRule("lines.*.newSalePrice", "El precio de venta nuevo"),
  optionalProfitPercentRule("lines.*.newProfitPercent"),
  upper(body("lines.*.lotNumber").optional({ values: "falsy" }).isString().trim().isLength({ max: 40 }).withMessage("El lote admite hasta 40 caracteres."))
    .optional({ values: "falsy" })
    .matches(LOT_PATTERN)
    .withMessage("El lote admite letras, números, espacios y - / ."),
  isoDate(body("lines.*.expiryDate").optional({ values: "falsy" }), "La fecha de vencimiento no es válida."),
  // Marca, laboratorio y registro del lote (DESGLOSE_LOTE_MARCA_REGISTRO): sin enviar, los del producto.
  body("lines.*.braId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("La marca de la línea no es válida.").toInt(),
  body("lines.*.labId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("El laboratorio de la línea no es válido.").toInt(),
  upper(optionalText("lines.*.sanitaryRegistration", "El registro sanitario", 100)),
  body("lines.*.serials").optional({ values: "null" }).isArray({ max: MAX_SERIALS_PER_LINE }).withMessage(`Hasta ${MAX_SERIALS_PER_LINE} seriales por línea.`),
  upper(body("lines.*.serials.*").isString().trim().notEmpty().withMessage("Serial vacío.").isLength({ max: 60 }).withMessage("El serial admite hasta 60 caracteres.")),
  idempotencyKeyRule((req) => isNewRecord(req.body.purId)),
];

// Vista previa de importes: solo cantidades, costos y tarifas, sin productos ni lotes.
export const calculatePurchaseSchema = [
  body("lines").isArray({ max: MAX_LINES }).withMessage(`Las líneas deben ser una lista de hasta ${MAX_LINES}.`),
  body("lines.*.quantity").isInt({ min: 0, max: 1_000_000 }).withMessage("La cantidad debe ser un entero.").toInt(),
  body("lines.*.unitCost").customSanitizer(asText).isString().trim().matches(MONEY_PATTERN).withMessage("Costo inválido."),
  body("lines.*.vatRate").optional({ values: "null" }).customSanitizer(asText).isString().trim().matches(PERCENT_PATTERN).withMessage("Tarifa inválida."),
];

export const deletePurchaseSchema = [requiredId(body, "purId", "La compra")];

// Las transiciones exigen siempre la clave (WORKFLOW_STANDARD, regla 6).
export const confirmPurchaseSchema = [requiredId(body, "purId", "La compra"), idempotencyKeyRule(() => true)];

export const cancelPurchaseSchema = [
  requiredId(body, "purId", "La compra"),
  requiredId(body, "trrId", "El motivo de la anulación"),
  optionalText("observation", "La observación", 500),
  idempotencyKeyRule(() => true),
];
