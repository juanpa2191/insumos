// Esquemas de express-validator de un catálogo del patrón maestro (DEC-020), derivados de su
// declaración. Todo campo que llega tiene regla (ENDPOINT_STANDARD, paso 3).
import { body, query } from "express-validator";
import { idempotencyKeyRule, isNewRecord, optionalText, paginationRules, requiredId, requiredText, saveId, statusRule } from "./validation.utils.js";

const upperSanitizer = (chain) => chain.customSanitizer((value) => (typeof value === "string" ? value.toUpperCase() : value));

/** Regla de un campo al guardar: requerido u opcional, largo máximo y mayúsculas. */
const fieldRule = (field) => {
  const label = field.label.charAt(0).toUpperCase() + field.label.slice(1);
  const article = field.feminine ? "La" : "El";
  const chain = field.required ? requiredText(field.name, `${article} ${field.label}`, field.maxLength) : optionalText(field.name, label, field.maxLength);
  const withPattern = field.pattern ? chain.matches(field.pattern.regex).withMessage(field.pattern.message) : chain;
  return field.uppercase ? upperSanitizer(withPattern) : withPattern;
};

export const createMasterSchemas = (config) => {
  const idLabel = `${config.text.the.charAt(0).toUpperCase()}${config.text.the.slice(1)}`;
  return Object.freeze({
    pagination: [
      ...paginationRules(),
      ...config.fields.filter((f) => f.filter).map((f) => optionalText(f.name, f.label, f.maxLength)),
      body(config.idField).optional({ values: "falsy" }).isInt({ min: 1 }).toInt(),
    ],
    get: [requiredId(query, config.idField, idLabel)],
    select: [query("includeId").optional({ values: "falsy" }).isInt({ min: 1 }).toInt()],
    save: [
      saveId(config.idField),
      ...config.fields.map(fieldRule),
      idempotencyKeyRule((req) => isNewRecord(req.body[config.idField])),
    ],
    changeStatus: [requiredId(body, config.idField, idLabel), statusRule("staId")],
    remove: [requiredId(body, config.idField, idLabel)],
  });
};
