// Pipeline global de Express, en el orden de DEC-011:
// helmet → logger HTTP → CORS → body parsers → cookie-parser → compression → limpieza de entrada
// → estáticos de la SPA → rate limit → /api → 404 JSON de /api → fallback de la SPA → manejador de errores.
import fs from "node:fs";
import path from "node:path";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { SERVER_ROOT } from "./src/bootstrap/loadEnv.js";
import { corsOptions } from "./src/common/configs/cors.config.js";
import { httpLogger } from "./src/common/middlewares/httpLogger.middleware.js";
import { sanitizeInput } from "./src/common/middlewares/sanitize.middleware.js";
import { apiRateLimit } from "./src/common/middlewares/rateLimit.middleware.js";
import { createErrorMiddleware } from "./src/common/middlewares/error.middleware.js";
import { setSpaCacheHeaders } from "./src/common/utils/spaCache.utils.js";
import mainRoutes from "./src/modules/main.routes.js";
import { UNIQUES } from "./src/modules/main.uniques.js";

// Build de la SPA: client/dist (npm run build en client/). En desarrollo el cliente corre con Vite.
const SPA_DIR = path.resolve(SERVER_ROOT, "../client/dist");
const hasSpa = fs.existsSync(path.join(SPA_DIR, "index.html"));

export const createApp = () => {
  const app = express();
  app.disable("x-powered-by");
  // Detrás de un proxy (nginx), req.ip debe ser la IP del cliente para el rate limit y la bitácora.
  app.set("trust proxy", 1);

  // CSP de helmet por defecto, más blob: en img-src: la vista previa del logo, la firma y el QR de pago
  // (Parámetros) se muestra con URL.createObjectURL sobre la imagen que llega por la API con la sesión.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { "img-src": ["'self'", "data:", "blob:"] },
      },
    }),
  );
  app.use(httpLogger);
  app.use(cors(corsOptions));
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: "1mb" }));
  app.use(cookieParser());
  app.use(compression());
  app.use(sanitizeInput);

  if (hasSpa) app.use(express.static(SPA_DIR, { index: false, maxAge: "1h", setHeaders: setSpaCacheHeaders }));

  app.use("/api", apiRateLimit, mainRoutes);
  // Una ruta /api inexistente responde 404 JSON, nunca el HTML de la SPA.
  app.use("/api", (_req, res) => res.status(404).json({ success: false, message: "Ruta no encontrada." }));

  if (hasSpa) {
    app.get("*", (_req, res) => res.sendFile(path.join(SPA_DIR, "index.html")));
  }

  app.use(createErrorMiddleware({ duplicateMessages: UNIQUES.messages }));
  return app;
};
