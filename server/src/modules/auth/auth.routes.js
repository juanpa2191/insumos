import express from "express";
import { verifyToken } from "../../common/middlewares/authjwt.middleware.js";
import { validate } from "../../common/middlewares/validate.middleware.js";
import { authRateLimit, passwordResetRequestRateLimit } from "../../common/middlewares/rateLimit.middleware.js";
import { forgotPasswordSchema, loginSchema, resetPasswordSchema, updatePasswordSchema, updateThemeModeSchema } from "./auth.validation.js";
import {
  forgotPasswordController,
  loginController,
  logoutController,
  refreshController,
  resetPasswordController,
  updatePasswordController,
  updateThemeModeController,
  verifyTokenController,
} from "./auth.controller.js";

const routes = express.Router();

// Públicas a propósito: no exponen datos de un usuario; la identidad sale de las cookies.
routes.post("/login", authRateLimit, loginSchema, validate, loginController);
routes.post("/refresh", authRateLimit, refreshController);
routes.post("/logout", logoutController);
// Recuperación por correo (DEC-004): misma respuesta exista o no la cuenta; el código va solo por correo.
routes.post("/forgot_password", passwordResetRequestRateLimit, forgotPasswordSchema, validate, forgotPasswordController);
routes.post("/reset_password", authRateLimit, resetPasswordSchema, validate, resetPasswordController);

// Autoservicio: el sujeto es siempre req.user.
routes.get("/verify_token", verifyToken, verifyTokenController);
routes.put("/update_theme_mode", verifyToken, updateThemeModeSchema, validate, updateThemeModeController);
routes.put("/update_password", verifyToken, authRateLimit, updatePasswordSchema, validate, updatePasswordController);

export default routes;
