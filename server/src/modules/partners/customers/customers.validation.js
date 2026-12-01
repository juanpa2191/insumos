// Forma de cada campo de clientes (ENDPOINT_STANDARD, paso 3). Las reglas que dependen del tipo de
// documento (dígito de verificación, tipo de persona) y de las direcciones están en customersTerms.js.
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
import { PERSON_TYPES } from "./customersTerms.js";

const PERSON_TYPE_VALUES = Object.values(PERSON_TYPES);
const MAX_ADDRESSES = 30;

const upper = (chain) => chain.customSanitizer((value) => (typeof value === "string" ? value.toUpperCase() : value));
const filterId = (field) => body(field).optional({ values: "falsy" }).isInt({ min: 1 }).toInt();

const listFilters = () => [
  optionalText("document", "Documento", 20),
  optionalText("name", "Nombre", 150),
  filterId("depId"),
  filterId("munId"),
  body("personType").optional({ values: "falsy" }).isIn(PERSON_TYPE_VALUES).withMessage("Tipo de persona inválido."),
  filterId("cusId"),
];

export const paginationCustomersSchema = [...paginationRules(), ...listFilters()];

export const exportCustomersSchema = [...paginationRules(), ...listFilters(), exportFormatRule()];

export const getCustomerSchema = [requiredId(query, "cusId", "El cliente")];

export const getCustomersSelectSchema = [query("includeId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt()];

export const getMunicipalitiesSchema = [requiredId(query, "depId", "El departamento")];

export const saveCustomerSchema = [
  saveId("cusId"),
  requiredId(body, "idtId", "El tipo de documento"),
  requiredText("documentNumber", "El número de documento", 20),
  body("personType").isIn(PERSON_TYPE_VALUES).withMessage("Indica si el cliente es persona natural o jurídica."),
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
  upper(optionalText("contactName", "El solicitante", 120)),
  optionalText("contactPhone", "El celular del solicitante", 30),
  optionalText("notes", "Las observaciones", 500),
  body("addresses")
    .isArray({ min: 1, max: MAX_ADDRESSES })
    .withMessage(`El cliente necesita entre 1 y ${MAX_ADDRESSES} direcciones de entrega.`),
  body("addresses.*.cadId").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("Dirección inválida.").toInt(),
  upper(requiredText("addresses.*.name", "El nombre de la sede", 80)),
  upper(requiredText("addresses.*.address", "La dirección", 200)),
  requiredId(body, "addresses.*.munId", "El municipio"),
  optionalText("addresses.*.phone", "El teléfono de la sede", 30),
  optionalText("addresses.*.deliveryNotes", "Las indicaciones de entrega", 300),
  body("addresses.*.isMain").optional().isBoolean({ loose: false }).withMessage("Principal debe ser sí o no.").toBoolean(true),
  idempotencyKeyRule((req) => isNewRecord(req.body.cusId)),
];

export const changeStatusCustomerSchema = [requiredId(body, "cusId", "El cliente"), statusRule("staId")];

export const deleteCustomerSchema = [requiredId(body, "cusId", "El cliente")];
