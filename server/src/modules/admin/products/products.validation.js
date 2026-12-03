// Forma de cada campo de productos (ENDPOINT_STANDARD, paso 3). Las reglas que dependen del tipo
// (medicamento, servicio, IVA, contenido) están en productsTerms.js.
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
  requiredText,
  saveId,
  statusRule,
} from "../../../common/utils/validation.utils.js";
import { MONEY_PATTERN, PERCENT_PATTERN } from "../../../common/utils/money.utils.js";
import { MAX_BARCODES, PRODUCT_USAGES } from "./productsTerms.js";

const USAGES = Object.values(PRODUCT_USAGES);
const MAX_CHILDREN = 20;
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9 .\-/]*$/;

const upper = (chain) => chain.customSanitizer((value) => (typeof value === "string" ? value.toUpperCase() : value));
const optionalId = (field) => body(field).optional({ values: "null" }).isInt({ min: 1 }).withMessage(`${field} inválido.`).toInt();
const flag = (field, label) => body(field).isBoolean({ loose: false }).withMessage(`${label} debe ser sí o no.`).toBoolean(true);

const listFilters = () => [
  optionalText("code", "Código", 30),
  optionalText("name", "Nombre", 200),
  body("ptyId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("catId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("braId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("labId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
  body("usage").optional({ values: "falsy" }).isIn(USAGES).withMessage("Uso inválido."),
  body("prdId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
];

export const paginationProductsSchema = [...paginationRules(), ...listFilters()];

export const productFilterOptionsSchema = [...paginationRules(), ...listFilters()];

export const exportProductsSchema = [...paginationRules(), ...listFilters(), exportFormatRule()];

export const getProductSchema = [requiredId(query, "prdId", "El producto")];

export const getProductsSelectSchema = [query("includeId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt(), optionalText("search", "La búsqueda", 120, query)];

export const saveProductSchema = [
  saveId("prdId"),
  upper(requiredText("code", "El código", 30)).matches(CODE_PATTERN).withMessage("El código admite letras, números, espacios y . - /"),
  upper(requiredText("name", "El nombre", 200)),
  upper(optionalText("description", "La descripción", 1000)),
  requiredId(body, "ptyId", "El tipo de producto"),
  requiredId(body, "catId", "La categoría"),
  optionalId("braId"),
  optionalId("labId"),
  upper(optionalText("reference", "La referencia", 100)),
  upper(optionalText("sanitaryRegistration", "El registro sanitario", 100)),
  body("usage").isIn(USAGES).withMessage("Indica si el producto es de uso humano o veterinario."),
  requiredId(body, "saleUnitPrsId", "La unidad de venta"),
  body("contentQuantity").optional({ values: "null" }).isInt({ min: 1, max: 1_000_000 }).withMessage("La cantidad del contenido debe ser un entero positivo.").toInt(),
  optionalId("contentPrsId"),
  body("salePrice")
    .customSanitizer((value) => (typeof value === "number" ? String(value) : value))
    .isString()
    .withMessage("El precio de venta es requerido.")
    .trim()
    .matches(MONEY_PATTERN)
    .withMessage("El precio de venta debe ser un número positivo con hasta 2 decimales, sin separador de miles."),
  optionalProfitPercentRule("profitPercent"),
  flag("hasVat", "Lleva IVA"),
  body("vatRate")
    .optional({ values: "null" })
    .customSanitizer((value) => (typeof value === "number" ? String(value) : value))
    .isString()
    .trim()
    .matches(PERCENT_PATTERN)
    .withMessage("La tarifa de IVA debe ser un número con hasta 2 decimales."),
  flag("tracksLot", "Maneja lote"),
  flag("tracksExpiry", "Maneja vencimiento"),
  flag("isSterile", "Estéril"),
  flag("coldChain", "Cadena de frío"),
  body("minStock").optional({ values: "null" }).isInt({ min: 0, max: 1_000_000 }).withMessage("La existencia mínima debe ser un entero entre 0 y 1.000.000.").toInt(),
  optionalId("phfId"),
  body("ingredients").optional({ values: "null" }).isArray({ max: MAX_CHILDREN }).withMessage(`Hasta ${MAX_CHILDREN} principios activos.`),
  upper(body("ingredients.*.name").isString().trim().notEmpty().withMessage("El nombre del principio activo es requerido.").isLength({ max: 150 })),
  upper(body("ingredients.*.concentration").optional({ values: "null" }).isString().trim().isLength({ max: 100 }).withMessage("La concentración admite hasta 100 caracteres.")),
  body("routeIds").optional({ values: "null" }).isArray({ max: MAX_CHILDREN }).withMessage(`Hasta ${MAX_CHILDREN} vías de administración.`),
  body("routeIds.*").isInt({ min: 1 }).withMessage("Vía de administración inválida.").toInt(),
  body("barcodes").optional({ values: "null" }).isArray({ max: MAX_BARCODES }).withMessage(`Hasta ${MAX_BARCODES} códigos de barras.`),
  body("barcodes.*").isString().withMessage("Código de barras inválido.").trim().isLength({ max: 120 }).withMessage("El código de barras es demasiado largo."),
  idempotencyKeyRule((req) => isNewRecord(req.body.prdId)),
];

export const changeStatusProductSchema = [requiredId(body, "prdId", "El producto"), statusRule("staId")];

export const deleteProductSchema = [requiredId(body, "prdId", "El producto")];

// Lo leído por la pistola o la cámara puede traer el separador GS1 (): no se recorta por dentro.
const scannedCode = (location) =>
  location("code").isString().withMessage("Lee o escribe un código de barras.").trim().notEmpty().withMessage("Lee o escribe un código de barras.").isLength({ max: 120 }).withMessage("El código leído es demasiado largo.");

export const getProductByBarcodeSchema = [scannedCode(query)];

export const addProductBarcodeSchema = [requiredId(body, "prdId", "El producto"), scannedCode(body)];

export const getProductSuppliersSchema = [requiredId(query, "prdId", "El producto")];

// Vista previa del precio y el porcentaje (SPEC_PRECIO_GANANCIA): costo y uno de los dos.
export const calculateSalePriceSchema = [
  optionalMoneyRule("cost", "El costo"),
  optionalProfitPercentRule("percent"),
  optionalMoneyRule("price", "El precio de venta"),
  body().custom((value) => {
    const hasPercent = value.percent !== undefined && value.percent !== null && value.percent !== "";
    const hasPrice = value.price !== undefined && value.price !== null && value.price !== "";
    if (hasPercent === hasPrice) throw new Error("Envía el porcentaje o el precio de venta, uno de los dos.");
    return true;
  }),
];

// Historial de precios (SPEC_HISTORIAL_PRECIOS).
export const getPriceHistorySchema = [requiredId(query, "prdId", "El producto")];

export const paginationPriceChangesSchema = [
  ...paginationRules(),
  optionalText("search", "La búsqueda", 120),
  body("trend").optional({ values: "falsy" }).isIn(["UP", "DOWN", "SAME"]).withMessage("Tendencia inválida."),
];
