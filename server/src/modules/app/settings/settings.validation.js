import { body } from "express-validator";

export const saveSettingSchema = [
  body("key").isString().withMessage("El parámetro es requerido.").trim().isLength({ min: 1, max: 60 }).withMessage("El parámetro es requerido."),
  body("value")
    .customSanitizer((value) => (typeof value === "number" ? String(value) : value))
    .isString()
    .withMessage("El valor es requerido.")
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage("El valor es requerido."),
];
