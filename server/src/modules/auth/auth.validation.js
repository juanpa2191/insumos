import { body } from "express-validator";
import { emailRule, passwordRule } from "../../common/utils/validation.utils.js";

export const loginSchema = [
  emailRule("email"),
  body("password").isString().withMessage("La contraseña es requerida.").notEmpty().withMessage("La contraseña es requerida.").isLength({ max: 72 }),
];

export const updateThemeModeSchema = [body("themeMode").isIn(["light", "dark"]).withMessage("Tema inválido.")];

export const updatePasswordSchema = [
  body("currentPassword").isString().notEmpty().withMessage("La contraseña actual es requerida.").isLength({ max: 72 }),
  passwordRule("newPassword"),
];

// Recuperación por correo (DEC-004; DESGLOSE_CORREO_ETAPA_C).
export const forgotPasswordSchema = [emailRule("email")];

export const resetPasswordSchema = [
  emailRule("email"),
  body("code").isString().trim().matches(/^\d{6}$/).withMessage("El código tiene 6 dígitos."),
  passwordRule("newPassword"),
];
