import { body } from "express-validator";

export const saveSettingSchema = [
  body("key").isString().withMessage("El parámetro es requerido.").trim().isLength({ min: 1, max: 60 }).withMessage("El parámetro es requerido."),
  body("value")
    .customSanitizer((value) => (typeof value === "number" ? String(value) : value))
    .isString()
    .withMessage("El valor es requerido.")
    .trim()
    .isLength({ max: 2000 })
    .withMessage("El valor admite hasta 2000 caracteres."),
];

export const companyImageKeySchema = (location) => [location("key").isIn(["LOGO", "SIGNATURE", "PAYMENT_QR"]).withMessage("Imagen inválida.")];

export const saveCompanyImageSchema = [
  ...companyImageKeySchema(body),
  body("dataUrl").isString().withMessage("Elige una imagen.").isLength({ min: 1, max: 700_000 }).withMessage("La imagen debe pesar máximo 500 KB."),
];
