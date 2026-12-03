# Desglose en tareas: la aplicación como PWA instalable

**Propuesta:** [`SPEC_PWA.md`](SPEC_PWA.md) (2026-12-02). Aprobada por el usuario el 2026-12-02 (dependencia y enfoque).
**Clasificación:** infraestructura del cliente, más un ajuste de estáticos en el servidor. Sin BD, sin endpoint y sin permisos.
**Estado:** aprobado el 2026-12-02. T1 implementada (íconos e `index.html`; lint y build). T2 implementada (`vite-plugin-pwa` 1.3.0, DEC-042; lint, build, 532 tests y `preview` con proxy a `/api` y `/socket.io` probado por HTTP; `npm audit`: sin altas ni críticas, 4 moderadas de `minimatch` vía `workbox-build`). T3 implementada (`PwaUpdater` en `App.jsx`, `OfflineNotice` en `MainLayout`; lint y build), **falta su prueba en el navegador**. T4 implementada (`spaCache.utils.js` con su test; 541 tests; probado con `curl` contra el servidor: `sw.js`, `manifest.webmanifest` y `push-sw.js` con `no-cache`, `assets/` con `max-age=3600`). T5: documentación hecha (`PROJECT_STATE`, `STACK` con "Probar la PWA", `FRONTEND_STANDARD`) el 2026-12-03. Prueba en el navegador hecha por el usuario el 2026-12-03 (T3 y punto 1 de T5, incluido Android): todo correcto. Sin probar: iPhone. **Todas las fichas terminadas.**

## Decisiones del planificador

Quien implementa no cambia ninguna de estas decisiones. Si una no se puede cumplir, para y lo reporta.

| # | Decisión | Por qué |
| --- | --- | --- |
| P1 | `vite-plugin-pwa` como `devDependency`, versión 1.x (la que acepte `vite@^7` como peer). Si `npm install` reporta conflicto de peer con Vite 7: **parar y reportar**, sin `--force` ni `--legacy-peer-deps` | Solo actúa en el build; CI_STANDARD regla 2 |
| P2 | `registerType: 'prompt'`, `injectRegister: false` (el registro lo hace el hook `useRegisterSW` de `virtual:pwa-register/react`) | Nunca recargar sola en medio de un formulario |
| P3 | Workbox: `globPatterns: ['**/*.{js,css,html,svg,png,woff2}']`, `navigateFallback: 'index.html'`, `navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//]`, `cleanupOutdatedCaches: true`, `importScripts: ['push-sw.js']`, `globIgnores: ['push-sw.js']`, **sin `runtimeCaching`** | Solo la cáscara; ninguna respuesta de la API queda en el disco (DEC-042). `push-sw.js` es de la etapa F (ver P12) |
| P4 | `devOptions: { enabled: false }` | En `npm run dev` no hay service worker |
| P5 | Manifest: `name: 'Insumos Médicos'`, `short_name: 'Insumos'`, `description: 'Compra, inventario, venta y cobro de insumos médicos'`, `lang: 'es'`, `display: 'standalone'`, `theme_color: '#0277BD'`, `background_color: '#FFFFFF'`. `start_url` y `scope` los pone el plugin desde `base` | `#0277BD` = `primary.main` del tema claro (`client/src/themes/palette.js`, DEC-038) |
| P6 | Íconos en `client/public/images/`: `pwa-64x64.png`, `pwa-192x192.png`, `pwa-512x512.png`, `maskable-icon-512x512.png`, `apple-touch-icon-180x180.png`, generados desde `logo.svg` con `npx @vite-pwa/assets-generator --preset minimal-2023`, **sin agregarlo a `package.json`** | Una sola vez; se regeneran con el logo de la empresa cuando exista |
| P7 | Versión nueva: toast de `react-toastify` (ya instalado) con `autoClose: false`, `closeOnClick: false`, `toastId: 'pwa-update'`, texto **"Hay una versión nueva de la aplicación."** y botón **"Actualizar"** que llama `updateServiceWorker(true)`. Búsqueda de versión nueva cada **60 minutos** con `registration.update()` | Un solo aviso, aunque la búsqueda se repita |
| P8 | Sin conexión: `Alert` de MUI `severity="warning"` arriba del contenido de `MainLayout`, con el texto **"Sin conexión a internet. Puedes ver esta pantalla, pero no consultar ni guardar datos hasta que vuelva."**, mientras `navigator.onLine === false` (eventos `online`/`offline`). Con `role="status"` | Aviso visible sin bloquear la pantalla |
| P9 | Servidor: `sw.js`, `registerSW.js`, `manifest.webmanifest` y `push-sw.js` con `Cache-Control: no-cache`; el resto de los estáticos sigue con `maxAge: "1h"` | Una versión publicada llega enseguida |
| P10 | Regla nueva **DEC-042**: "El service worker solo guarda la cáscara estática del build; nunca respuestas de `/api` ni `/socket.io`". Se crea en T2, junto con el código que la cumple, porque el test guardián de fichas DEC falla si el código cita una ficha que no existe | Una regla vive en un lugar |
| P12 | **Coordinación con la etapa F (push)**, acordada con la sesión que la implementa el 2026-12-02: hay **un solo service worker**, el `sw.js` que genera este plugin. La etapa F crea `client/public/push-sw.js` (solo `push` y `notificationclick`, sin `fetch` ni caché) y `sw.js` lo carga con `importScripts`. La etapa F no crea manifest ni íconos ni toca `index.html`, `vite.config.js` ni `server/app.js`. Mientras no haya `sw.js` (en desarrollo), la etapa F registra `push-sw.js` en el mismo alcance; al registrarse `sw.js`, reemplaza el script y la suscripción push se conserva | Un sitio admite un solo service worker por alcance; [desglose F](DESGLOSE_NOTIFICACIONES_ETAPA_F.md) |
| P13 | `npm run preview` en el **puerto 3001** (`strictPort`), no en el 3000 de `npm run dev`. Decidido al implementar T2, después de revisar la etapa F | El `sw.js` del build quedaría registrado en `localhost:3000` y en `dev` seguiría sirviendo la versión compilada vieja. El servidor acepta el origen 3001 por el proxy (probado: `/api` y el handshake de Socket.IO responden 200) |
| P11 | Componentes nuevos en `client/src/ui-component/extended/` (carpeta existente): `PwaUpdater.jsx` y `OfflineNotice.jsx`, en PascalCase como sus vecinos (DEC-031) | Sin estructura nueva |

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| T1 | Íconos y `index.html` | — | Cliente (estáticos) |
| T2 | Plugin, manifest, proxy de `preview` y DEC-042 | T1 | Cliente (build) |
| T3 | Avisos: versión nueva y sin conexión | T2 | Cliente (React) |
| T4 | `no-cache` para los archivos de la PWA | — | Servidor |
| T5 | Documentación y prueba en vivo | T3, T4 | Documentación |

T1 y T4 pueden hacerse en paralelo.

---

## Tarea T1 — Generar los íconos y corregir `index.html`

| | |
| --- | --- |
| **Objetivo** | Los íconos de la PWA existen en `client/public/images/` e `index.html` tiene el título, el color y el ícono de Apple correctos |
| **Archivos que crea o modifica** | Crea: `client/public/images/pwa-64x64.png`, `pwa-192x192.png`, `pwa-512x512.png`, `maskable-icon-512x512.png`, `apple-touch-icon-180x180.png`. Modifica: `client/index.html` |
| **No tocar** | `client/public/favicon.png`, `client/public/images/logo.svg`, `client/package.json` |
| **Copiar la forma de** | — |
| **Reglas que aplican** | [FRONTEND_STANDARD](../../engineering/standards/FRONTEND_STANDARD.md) regla 14 (sin scripts de terceros en `index.html`); [DEC-038](../../engineering/decisiones/DEC-038-dandelion-base-visual.md) (color y licencia del logo); [DEC-031](../../engineering/decisiones/DEC-031-mayusculas-nombres-archivo.md) |
| **Datos concretos** | Ver P6. `<title>Insumos Médicos</title>`; `<meta name="theme-color" content="#0277BD" />`; `<link rel="apple-touch-icon" href="/images/apple-touch-icon-180x180.png" />` |

**Pasos**

1. `cd client && npx @vite-pwa/assets-generator --preset minimal-2023 public/images/logo.svg`
2. Dejar en `client/public/images/` solo los cinco PNG de P6. Borrar lo demás que haya generado el comando (por ejemplo `favicon.ico`).
3. En `client/index.html`: cambiar el `<title>` de `Template` a `Insumos Médicos` y `theme-color` de `#039BE5` a `#0277BD`, y agregar el `apple-touch-icon` debajo del `<link rel="icon">`. No agregar ningún `<script>`.

**Criterios de aceptación**

- [ ] Los cinco PNG existen con esos nombres exactos y abren con el tamaño de su nombre
- [ ] `index.html` tiene título, color e ícono de Apple, y ningún script nuevo
- [ ] `package.json` y `package-lock.json` sin cambios

**Verificación**

```bash
cd client && npm run lint && npm run build
```

---

## Tarea T2 — Configurar `vite-plugin-pwa`, el proxy de `preview` y la ficha DEC-042

| | |
| --- | --- |
| **Objetivo** | `npm run build` genera `dist/sw.js` y `dist/manifest.webmanifest`; `npm run preview` llega al servidor; la regla DEC-042 está escrita |
| **Archivos que crea o modifica** | `client/package.json`, `client/package-lock.json`, `client/vite.config.js`; crea `engineering/decisiones/DEC-042-pwa-solo-cascara.md`; modifica `engineering/decisiones/README.md` (fila del índice) |
| **No tocar** | `client/src/**` (el registro del service worker es la T3), `server/` |
| **Copiar la forma de** | Ficha: [`DEC-041`](../../engineering/decisiones/DEC-041-bandeja-salida-correo.md) con [`DECISION_TEMPLATE`](../../engineering/templates/DECISION_TEMPLATE.md). Fila del índice: la de DEC-041 |
| **Reglas que aplican** | [CI_STANDARD](../../engineering/standards/CI_STANDARD.md) reglas 1, 2 y 6 (lock versionado, `npm audit --audit-level=high` sin altas ni críticas); P1–P5 y P10 |
| **Datos concretos** | Ver P1–P5. DEC-042: título "PWA: el service worker solo guarda la cáscara"; tipo Obligatoria; fecha 2026-12-02; regla: precache de los archivos del build, sin `runtimeCaching`, `/api/` y `/socket.io/` fuera del fallback de navegación, actualización con aviso (`prompt`), nunca `autoUpdate`; dónde se cumple: `client/vite.config.js`; motivo: datos de clientes, precios y costos fuera del disco del equipo |

**Pasos**

1. `cd client && npm install -D vite-plugin-pwa@^1` (si hay conflicto de peer con Vite 7, parar: P1).
2. `npm audit --audit-level=high`: sin altas ni críticas. Si aparece alguna, parar y reportar.
3. En `vite.config.js`, importar `{ VitePWA } from 'vite-plugin-pwa'` y agregarlo a `plugins` después de `react()`:

   ```js
   VitePWA({
     registerType: 'prompt',
     injectRegister: false,
     devOptions: { enabled: false },
     includeAssets: ['favicon.png', 'images/apple-touch-icon-180x180.png'],
     manifest: {
       name: 'Insumos Médicos',
       short_name: 'Insumos',
       description: 'Compra, inventario, venta y cobro de insumos médicos',
       lang: 'es',
       display: 'standalone',
       theme_color: '#0277BD',
       background_color: '#FFFFFF',
       icons: [
         { src: 'images/pwa-64x64.png', sizes: '64x64', type: 'image/png' },
         { src: 'images/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
         { src: 'images/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
         { src: 'images/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
       ]
     },
     workbox: {
       // DEC-042: solo la cáscara del build; nada de /api ni /socket.io.
       globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
       navigateFallback: 'index.html',
       navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//],
       cleanupOutdatedCaches: true,
       // Etapa F (push): push-sw.js vive en public/ y se carga aparte, no se precachea (P12).
       importScripts: ['push-sw.js'],
       globIgnores: ['push-sw.js']
     }
   })
   ```

4. Sacar el objeto `proxy` de `server` a una constante (`const proxy = { '/api': …, '/socket.io': … }`, mismos valores) y usarla en `server` y en `preview`: `preview: { port: 3001, strictPort: true, proxy }` (P13).
5. Escribir `DEC-042-pwa-solo-cascara.md` y agregar su fila al índice de `engineering/decisiones/README.md`.

**Criterios de aceptación**

- [ ] `npm run build` termina sin errores y `client/dist/` contiene `sw.js`, `manifest.webmanifest` y `registerSW.js` o el equivalente del plugin
- [ ] `client/dist/sw.js` no contiene `runtimeCaching` ni rutas `/api` salvo en la lista de exclusión; contiene `importScripts("push-sw.js")` y `push-sw.js` no está en la lista de precache
- [ ] Si `client/public/push-sw.js` todavía no existe (etapa F sin hacer), el build igual termina; anotar en el reporte que la prueba en vivo del push queda para la etapa F
- [ ] `package-lock.json` versionado; `npm audit --audit-level=high` sin hallazgos
- [ ] `npm run preview` con el servidor arrancado: el login funciona (el proxy llega a `/api`)
- [ ] El test guardián de fichas DEC pasa

**Verificación**

```bash
cd client && npm run lint && npm run build && npm audit --audit-level=high
cd ../server && npm test
```

---

## Tarea T3 — Aviso de versión nueva y aviso sin conexión

| | |
| --- | --- |
| **Objetivo** | La app registra el service worker, avisa cuando hay una versión nueva y muestra un aviso mientras no hay conexión |
| **Archivos que crea o modifica** | Crea: `client/src/ui-component/extended/PwaUpdater.jsx` y `client/src/ui-component/extended/OfflineNotice.jsx`. Modifica: `client/src/App.jsx` y `client/src/layout/MainLayout/index.jsx` |
| **No tocar** | `client/vite.config.js`, `client/src/api/**`, `client/src/contexts/**` (la sesión y el socket no cambian) |
| **Copiar la forma de** | Estilo de componente: `client/src/ui-component/extended/Loader.jsx`. Toasts: el `ToastContainer` que ya está en `client/src/App.jsx` |
| **Reglas que aplican** | [FRONTEND_STANDARD](../../engineering/standards/FRONTEND_STANDARD.md) (accesibilidad, imports absolutos desde `src`); [DESIGN_SYSTEM](../../engineering/standards/DESIGN_SYSTEM.md); mobile first a 360/390 px con áreas táctiles de 44 px; P7, P8 y P11 |
| **Datos concretos** | Textos exactos de P7 y P8. `toastId: 'pwa-update'`. Intervalo: `60 * 60 * 1000` |

**Pasos**

1. `PwaUpdater.jsx`: usa `useRegisterSW` de `virtual:pwa-register/react`. En `onRegisteredSW(url, registration)`, si hay `registration`, programa `setInterval(() => registration.update(), 60 * 60 * 1000)`. Cuando `needRefresh` sea `true`, muestra el toast de P7 con un `Button` "Actualizar" (`variant="contained"`, `size="small"`) que llama `updateServiceWorker(true)`. No renderiza nada (`return null`).
2. `OfflineNotice.jsx`: estado inicial `!navigator.onLine`; escucha `online`/`offline` en `window` y se limpia al desmontar. Con conexión, `return null`. Sin conexión, el `Alert` de P8 con `role="status"`.
3. `App.jsx`: montar `<PwaUpdater />` al lado de `<Toasts />` (dentro de los providers, para que el toast use el tema). Así funciona también en el login.
4. `MainLayout/index.jsx`: montar `<OfflineNotice />` dentro de `<Box component="main" …>`, como primer hijo, antes del título.
5. Si ESLint no resuelve `virtual:pwa-register/react`, **no desactivar reglas**: parar y reportar.

**Criterios de aceptación**

- [ ] Con `npm run build && npm run preview`: DevTools → Application → Service workers muestra `sw.js` *activated and running*
- [ ] Casilla **Offline** en DevTools y recarga: la app abre desde la caché y aparece el aviso de P8; al desmarcarla, el aviso desaparece
- [ ] Cambiar un texto cualquiera, `npm run build` de nuevo y recargar: aparece el toast "Hay una versión nueva de la aplicación."; "Actualizar" recarga con la versión nueva; sin pulsarlo, la página no se recarga sola (revertir el texto de prueba)
- [ ] A 360 px, el toast y el aviso se leen completos y el botón mide al menos 44 px de alto en pantalla táctil
- [ ] Sin cambios fuera de los cuatro archivos

**Verificación**

```bash
cd client && npm run lint && npm run build
```

---

## Tarea T4 — `no-cache` para los archivos de la PWA en el servidor

| | |
| --- | --- |
| **Objetivo** | En producción, `sw.js`, `registerSW.js`, `manifest.webmanifest` y `push-sw.js` se sirven con `Cache-Control: no-cache`, y el resto de los estáticos sigue igual |
| **Archivos que crea o modifica** | Crea: `server/src/common/utils/spaCache.utils.js` y `server/test/common/utils/spaCache.utils.test.js`. Modifica: `server/app.js` (solo la línea de `express.static`) |
| **No tocar** | El orden del pipeline de `app.js` (DEC-011), `helmet()`, el fallback de la SPA |
| **Copiar la forma de** | Utilidad y test: cualquier par de `server/src/common/utils/*.utils.js` con su test en `server/test/common/utils/` |
| **Reglas que aplican** | [DEC-011](../../engineering/decisiones/DEC-011-endurecimiento-base.md) (orden del pipeline); [TESTING_STANDARD](../../engineering/standards/TESTING_STANDARD.md); P9 |
| **Datos concretos** | Nombres: `PWA_NO_CACHE_FILES = ['sw.js', 'registerSW.js', 'manifest.webmanifest', 'push-sw.js']`; función `setSpaCacheHeaders(res, filePath)` |

**Pasos**

1. `spaCache.utils.js`: exportar `PWA_NO_CACHE_FILES` (congelado) y `setSpaCacheHeaders(res, filePath)`, que llama `res.setHeader('Cache-Control', 'no-cache')` solo si `path.basename(filePath)` está en la lista.
2. `app.js`: `express.static(SPA_DIR, { index: false, maxAge: "1h", setHeaders: setSpaCacheHeaders })`. `serve-static` no pisa un `Cache-Control` que ya puso `setHeaders`.
3. Test: los cuatro nombres (también con ruta, por ejemplo `/x/dist/sw.js`) llaman `setHeader` con `no-cache`; `assets/index-abc123.js` y `index.html` no lo llaman.

**Criterios de aceptación**

- [ ] Test nuevo en verde; la suite completa en verde
- [ ] Con `client/dist` generado (T2) y el servidor arrancado: `curl -I http://localhost:4000/sw.js` trae `Cache-Control: no-cache`, y `curl -I` de un archivo de `assets/` trae `max-age=3600`

**Verificación**

```bash
cd server && npm run lint && npm test
```

---

## Tarea T5 — Documentación y prueba en vivo

| | |
| --- | --- |
| **Objetivo** | La documentación refleja la PWA y la prueba en vivo queda registrada |
| **Archivos que crea o modifica** | `engineering/PROJECT_STATE.md`, `engineering/STACK.md`, `engineering/standards/FRONTEND_STANDARD.md`, este desglose ("Estado") y `SPEC_PWA.md` ("Estado") |
| **No tocar** | Código |
| **Copiar la forma de** | Las filas existentes de "Implementado — CONFIRMADO" en `PROJECT_STATE.md` |
| **Reglas que aplican** | [`AGENT_WORKFLOW`](../../engineering/AGENT_WORKFLOW.md) pasos 8 y 10; marcar CONFIRMADO solo lo probado |

**Pasos**

1. Prueba en vivo (`npm run build && npm run preview` en el cliente, en `http://localhost:3001`, servidor arrancado):
   - DevTools → Application → **Manifest**: sin errores, íconos visibles, instalable.
   - **Service workers**: *activated and running*. **Cache storage**: ninguna entrada de `/api`.
   - **Lighthouse**: categoría PWA o "instalable" en verde.
   - Consola: sin errores de CSP.
   - Teléfono Android por USB: `chrome://inspect` → **Port forwarding** `3001` → `localhost:3001`; en el teléfono, abrir `localhost:3001`, instalar, abrir desde el ícono (sin barra del navegador), login, una pantalla con datos, modo avión (aviso P8), volver.
2. `PROJECT_STATE.md`: fila "PWA" en "Implementado — CONFIRMADO" con lo probado y la fecha. Anotar que **en producción la instalación exige HTTPS**.
3. `STACK.md`: `vite-plugin-pwa` en la tabla del cliente; bajo "Comandos → Cliente", `npm run preview` aclarando "build con service worker; con proxy a /api"; en "Despliegue de referencia", HTTPS obligatorio para instalar; un párrafo "Probar la PWA" con los pasos del punto 1 (PC: `localhost`; Android: `chrome://inspect`; iPhone o red local: HTTPS con `mkcert` o un túnel).
4. `FRONTEND_STANDARD.md`: una línea que enlace DEC-042 donde corresponda (estado o reglas del cliente).
5. Cambiar "Estado" de este desglose y de la propuesta a "implementado", con la fecha y lo que no se pudo probar (por ejemplo iPhone).

**Criterios de aceptación**

- [ ] Todo lo marcado CONFIRMADO se probó; lo no probado dice que no se probó
- [ ] `cd server && npm test` en verde (guardián de fichas DEC)

**Si una ficha no alcanza:** parar y reportar qué falta. No decidir arquitectura, nombres, textos ni reglas que la ficha no da.
