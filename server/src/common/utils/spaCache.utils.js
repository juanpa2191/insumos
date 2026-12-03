// Caché HTTP de los estáticos de la SPA (DEC-042, docs/specs/DESGLOSE_PWA.md, T4).
// Los archivos de la PWA se revalidan siempre: una versión publicada llega enseguida y no después del maxAge
// de los demás estáticos. push-sw.js lo carga el sw.js con importScripts, que usa la caché HTTP.
import path from "node:path";

export const PWA_NO_CACHE_FILES = Object.freeze(["sw.js", "registerSW.js", "manifest.webmanifest", "push-sw.js"]);

/** `setHeaders` de express.static: `no-cache` para los archivos de la PWA; el resto queda con su maxAge. */
export const setSpaCacheHeaders = (res, filePath) => {
  if (PWA_NO_CACHE_FILES.includes(path.basename(filePath))) {
    res.setHeader("Cache-Control", "no-cache");
  }
};
