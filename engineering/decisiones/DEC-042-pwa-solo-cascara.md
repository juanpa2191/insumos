# DEC-042 — PWA: el service worker solo guarda la cáscara

**Fecha:** 2026-12-02 · **Tipo:** Obligatoria · **ADR:** —

## Contexto

La aplicación se instala como PWA ([SPEC_PWA](../../docs/specs/SPEC_PWA.md)) y recibe notificaciones push ([desglose F de notificaciones](../../docs/specs/DESGLOSE_NOTIFICACIONES_ETAPA_F.md)). Un service worker puede guardar en el disco del equipo cualquier respuesta que pase por él. Si guardara las respuestas de `/api`, los datos de clientes, precios y costos quedarían en el equipo, fuera del control de la sesión: seguirían ahí al cerrar sesión, expirar el token o perder un permiso. Además, un service worker sin diseño puede dejar una versión vieja de la app pegada en los equipos.

## Decisión

- **Un solo service worker**: el `sw.js` que genera `vite-plugin-pwa` en el build (`generateSW`). Las notificaciones push viven en `client/public/push-sw.js` (solo `push` y `notificationclick`, sin `fetch` ni caché), que `sw.js` carga con `importScripts`.
- **Solo se guarda la cáscara** (precache de Workbox): los archivos del build (`js, css, html, svg, png, woff2`). **Sin `runtimeCaching`**: ninguna respuesta de `/api` ni de `/socket.io` se guarda.
- Las navegaciones responden `index.html` desde la caché, salvo `/api/` y `/socket.io/` (`navigateFallbackDenylist`).
- **Actualización con aviso** (`registerType: 'prompt'`): la versión nueva se aplica cuando el usuario pulsa "Actualizar". Nunca `autoUpdate`, porque recarga la página en medio de un formulario.
- En desarrollo (`npm run dev`) no hay service worker de la PWA. El build se prueba con `npm run preview` en el puerto 3001, para que su service worker no quede registrado en el origen de desarrollo.
- El servidor sirve `sw.js`, `registerSW.js`, `manifest.webmanifest` y `push-sw.js` con `Cache-Control: no-cache`.

## Descartado

- **Guardar respuestas de la API** para trabajar sin conexión: deja datos sensibles en el equipo y exige diseñar la sincronización. Trabajar sin conexión queda fuera de alcance.
- **Service worker escrito a mano**: hay que mantener la lista de archivos con hash, el versionado y la limpieza de cachés.
- **`autoUpdate`**: puede borrar una venta o una compra a medio escribir.
- **Dos service workers** (PWA y push): un alcance admite uno solo y uno reemplaza al otro.

## Qué implica

- Agregar `runtimeCaching`, o cualquier otro manejador de `fetch`, en `vite.config.js` o en `push-sw.js` requiere una ficha nueva que reemplace a esta.
- Un archivo nuevo en `client/public/` que el service worker cargue aparte (como `push-sw.js`) va en `globIgnores` y en la lista `no-cache` del servidor.

## Dónde

`client/vite.config.js` (configuración de `VitePWA`) · `client/public/push-sw.js` · `docs/specs/DESGLOSE_PWA.md`
