// Forma de cada campo de proveedores (ENDPOINT_STANDARD, paso 3). Las reglas del documento están en
// common/utils/identityDocument.utils.js.
import { body, query } from "express-validator";
import {
  exportFormatRule,
  idempotencyKeyRule,
  isNewRecord,
  optionalText,
  paginationRules,
  requiredId,
  requiredText,
  saveId,
  statusRule,
} from "../../../common/utils/validation.utils.js";
import { PERSON_TYPES } from "../../../common/utils/identityDocument.utils.js";

const PERSON_TYPE_VALUES = Object.values(PERSON_TYPES);

const upper = (chain) => chain.customSanitizer((value) => (typeof value === "string" ? value.toUpperCase() : value));
const filterId = (field) => body(field).optional({ values: "falsy" }).isInt({ min: 1 }).toInt();

const listFilters = () => [
  optionalText("document", "Documento", 20),
  optionalText("name", "Nombre", 150),
  filterId("depId"),
  filterId("munId"),
  body("personType").optional({ values: "falsy" }).isIn(PERSON_TYPE_VALUES).withMessage("Tipo de persona inválido."),
  filterId("supId"),
];

export const paginationSuppliersSchema = [...paginationRules(), ...listFilters()];

export const supplierFilterOptionsSchema = [...paginationRules(), ...listFilters()];

export const exportSuppliersSchema = [...paginationRules(), ...listFilters(), exportFormatRule()];

export const getSupplierSchema = [requiredId(query, "supId", "El proveedor")];

export const getSuppliersSelectSchema = [query("includeId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt()];

export const saveSupplierSchema = [
  saveId("supId"),
  requiredId(body, "idtId", "El tipo de documento"),
  requiredText("documentNumber", "El número de documento", 20),
  body("personType").isIn(PERSON_TYPE_VALUES).withMessage("Indica si el proveedor es persona natural o jurídica."),
  upper(requiredText("businessName", "La razón social", 150)),
  upper(optionalText("tradeName", "El nombre comercial", 150)),
  optionalText("phone", "El teléfono", 30),
  body("email")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .isEmail()
    .withMessage("Correo inválido.")
    .isLength({ max: 120 })
    .withMessage("El correo admite hasta 120 caracteres.")
    .toLowerCase(),
  upper(requiredText("address", "La dirección", 200)),
  requiredId(body, "munId", "El municipio"),
  idempotencyKeyRule((req) => isNewRecord(req.body.supId)),
];

export const changeStatusSupplierSchema = [requiredId(body, "supId", "El proveedor"), statusRule("staId")];

export const deleteSupplierSchema = [requiredId(body, "supId", "El proveedor")];
