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
const DISCOUNT_MESSAGE = "El descuento debe ser un número con hasta 2 decimales.";
// Descuento de la compra o de la línea (DESGLOSE_DESCUENTO_FECHA_PAGO): vacío = 0; el rango lo revisa purchasesTerms.
const discountRule = (field) =>
  body(field).optional({ values: "falsy" }).customSanitizer(asText).isString().withMessage(DISCOUNT_MESSAGE).trim().matches(PERCENT_PATTERN).withMessage(DISCOUNT_MESSAGE);
const SOURCE_MESSAGE = "El origen de la línea no es válido.";
const UNITS_MESSAGE = "La equivalencia debe ser un entero entre 1 y 100000.";
const unitsRule = (chain) => chain.isInt({ min: 1, max: 100_000 }).withMessage(UNITS_MESSAGE).toInt();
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

export const getSupplierInvoicePrefixesSchema = [requiredId(query, "supId", "El proveedor")];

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
    .withMessage("El número de factura admite letras, números y - / . (por ejemplo FV-001).")
    .matches(/\d/)
    .withMessage("Escribe el número de la factura, no solo la sigla."),
  // pur_invoice_date es la fecha de pago (DESGLOSE_DESCUENTO_FECHA_PAGO).
  isoDate(body("invoiceDate"), "La fecha de pago es requerida."),
  discountRule("discountPercent"),
  optionalText("notes", "Las observaciones", 500),
  body("lines").isArray({ max: MAX_LINES }).withMessage(`Las líneas deben ser una lista de hasta ${MAX_LINES}.`),
  requiredId(body, "lines.*.prdId", "El producto de la línea"),
  body("lines.*.quantity").isInt({ min: 1, max: 1_000_000 }).withMessage("La cantidad debe ser un entero mayor que 0.").toInt(),
  body("lines.*.unitCost").customSanitizer(asText).isString().withMessage("El costo unitario es requerido.").trim().matches(MONEY_PATTERN).withMessage("El costo unitario debe ser un número positivo con hasta 2 decimales, sin separador de miles."),
  body("lines.*.vatRate").optional({ values: "null" }).customSanitizer(asText).isString().trim().matches(PERCENT_PATTERN).withMessage("La tarifa de IVA debe ser un número con hasta 2 decimales."),
  discountRule("lines.*.discountPercent"),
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
  // Origen de la línea leída de la factura, para la memoria del proveedor (DESGLOSE_LECTURA_FOTO, tarea 5).
  body("lines.*.source").optional({ values: "null" }).isObject().withMessage("El origen de la línea no es válido."),
  body("lines.*.source.key").optional().isString().withMessage(SOURCE_MESSAGE).trim().isLength({ min: 3, max: 160 }).withMessage(SOURCE_MESSAGE).matches(/^D:/).withMessage(SOURCE_MESSAGE),
  body("lines.*.source.description").optional().isString().withMessage(SOURCE_MESSAGE).trim().isLength({ min: 1, max: 300 }).withMessage(SOURCE_MESSAGE),
  unitsRule(body("lines.*.source.invoiceUnits").optional()),
  unitsRule(body("lines.*.source.productUnits").optional()),
  body("lines.*.serials").optional({ values: "null" }).isArray({ max: MAX_SERIALS_PER_LINE }).withMessage(`Hasta ${MAX_SERIALS_PER_LINE} seriales por línea.`),
  upper(body("lines.*.serials.*").isString().trim().notEmpty().withMessage("Serial vacío.").isLength({ max: 60 }).withMessage("El serial admite hasta 60 caracteres.")),
  body("rinId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("La factura recibida no es válida.").toInt(),
  idempotencyKeyRule((req) => isNewRecord(req.body.purId)),
];

// Vista previa de importes: solo cantidades, costos y tarifas, sin productos ni lotes.
export const calculatePurchaseSchema = [
  body("lines").isArray({ max: MAX_LINES }).withMessage(`Las líneas deben ser una lista de hasta ${MAX_LINES}.`),
  body("lines.*.quantity").isInt({ min: 0, max: 1_000_000 }).withMessage("La cantidad debe ser un entero.").toInt(),
  body("lines.*.unitCost").customSanitizer(asText).isString().trim().matches(MONEY_PATTERN).withMessage("Costo inválido."),
  body("lines.*.vatRate").optional({ values: "null" }).customSanitizer(asText).isString().trim().matches(PERCENT_PATTERN).withMessage("Tarifa inválida."),
  discountRule("lines.*.discountPercent"),
  discountRule("discountPercent"),
];

// Lector de facturas (DESGLOSE_LECTURA_FOTO): la foto va en el cuerpo, en binario (la valida el service por
// su firma); aquí solo el proveedor ya elegido, si lo hay.
export const readInvoiceFileSchema = [query("supId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("El proveedor no es válido.").toInt()];

export const readInvoicePhotoSchema = [query("supId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("El proveedor no es válido.").toInt()];

export const convertInvoiceUnitsSchema = [
  body("quantity").isInt({ min: 1, max: 1_000_000 }).withMessage("La cantidad debe ser un entero mayor que 0.").toInt(),
  body("unitCost").optional({ values: "null" }).customSanitizer(asText).isString().withMessage("El valor unitario no es válido.").trim().matches(MONEY_PATTERN).withMessage("El valor unitario debe ser un número con hasta 2 decimales."),
  unitsRule(body("invoiceUnits")),
  unitsRule(body("productUnits")),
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
