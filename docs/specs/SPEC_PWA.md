# Propuesta de cambio: la aplicación como PWA instalable

> Propuesta ([`CHANGE_PROPOSAL`](../../engineering/templates/CHANGE_PROPOSAL.md)) del 2026-12-02. **Estado: aprobada por el usuario el 2026-12-02; implementada y probada en el navegador el 2026-12-03 (sin probar en iPhone)** (dependencia nueva y cambio de arquitectura del cliente, [`AGENT_WORKFLOW`](../../engineering/AGENT_WORKFLOW.md), paso 6). Desglose: [`DESGLOSE_PWA.md`](DESGLOSE_PWA.md).

| | |
| --- | --- |
| **Problema** | En el teléfono la app se usa desde una pestaña del navegador. No se puede instalar con su ícono, no abre a pantalla completa y, si se pierde la conexión, la pantalla queda en blanco o con errores de red. |
| **Comportamiento actual** | Sin manifest ni service worker: en DevTools → Application → Service workers no aparece nada. `index.html` dice `Template` y usa `theme-color` `#039BE5` (el color anterior a los ajustes de contraste de DEC-038). `npm run preview` no tiene proxy de `/api` ni de `/socket.io`. |
| **Comportamiento deseado** | La app se instala desde Chrome o Edge ("Instalar app") y desde Safari (Compartir → "Agregar a inicio"), y abre en modo `standalone` con su nombre e ícono. La cáscara (JS, CSS, HTML, íconos, fuentes) se guarda en caché y abre sin red. Sin conexión aparece un aviso. Cuando hay una versión nueva, se ofrece "Actualizar" y nunca se recarga sola en medio de un formulario. |
| **Clasificación** | Infraestructura del cliente, más un ajuste de encabezados en el servidor. Sin BD, sin endpoint y sin permisos. |
| **Módulos afectados** | Ninguno del dominio. Cambian `client/` (build, entrada, layout) y `server/app.js` (estáticos). |
| **Archivos afectados** | `client/package.json` y su lock, `client/vite.config.js`, `client/index.html`, `client/public/images/` (íconos nuevos), `client/src/App.jsx`, `client/src/layout/MainLayout/index.jsx`, dos componentes nuevos en `client/src/ui-component/extended/`, `server/app.js`, una utilidad y su test en `server/`, documentación. |

## Preguntas al pedido

- **¿El problema es real?** Sí. La política es diseñar primero para el teléfono (360/390 px), y quien despacha o recibe mercancía trabaja desde el teléfono con la cámara como lector de códigos.
- **¿Ya existe algo?** No. No hay manifest, service worker ni plugin.
- **¿Algo más simple?** Solo un manifest, sin service worker: se instala en Android, pero no abre sin red y Chrome lo considera una instalación pobre. Escribir el service worker a mano: más código propio que mantener (versionado de la caché, limpieza, actualización). El plugin genera ambos desde el build, así que es lo más simple que funciona bien.
- **¿Choca con una regla?** No con una regla escrita, pero hay un riesgo que se cierra con una regla nueva: **un service worker que guarde respuestas de `/api` dejaría datos de clientes, precios y costos en el disco del equipo, fuera del control de la sesión**. Queda prohibido y se registra en DEC-042. Ver "Riesgos".
- **¿Qué falta definir?** Lo decide esta propuesta (sección "Implementación recomendada"): qué se guarda en caché, cómo se actualiza, qué pasa sin red, con qué íconos.
- **Fuera de alcance:** trabajar sin conexión (guardar ventas o compras offline y sincronizar), notificaciones push del sistema operativo (las implementa la [etapa F de notificaciones](DESGLOSE_NOTIFICACIONES_ETAPA_F.md) con `client/public/push-sw.js`, que el `sw.js` de esta propuesta carga con `importScripts`: un solo service worker), sincronización en segundo plano.

## Impacto

| Área | Impacto |
| --- | --- |
| Base de datos | No aplica |
| API | No aplica: ningún endpoint cambia. El service worker no intercepta `/api` ni `/socket.io` |
| Backend | `server/app.js`: `sw.js`, `registerSW.js`, `manifest.webmanifest` y `push-sw.js` se sirven con `Cache-Control: no-cache` (el resto de los estáticos sigue con 1 h) |
| Frontend | Dependencia de desarrollo `vite-plugin-pwa`; manifest e íconos; aviso de versión nueva; aviso sin conexión; `index.html` corregido; proxy en `preview` |
| Autenticación / permisos | No aplica. Las cookies httpOnly y la renovación de sesión siguen igual: las peticiones a `/api` van siempre a la red |
| Transacciones, idempotencia, auditoría | No aplica |
| Invariantes | Nueva regla (DEC-042): el service worker solo guarda la cáscara estática; nunca respuestas de `/api` |
| Tests | Servidor: test de la utilidad de encabezados. Cliente: lint y build (el build genera `sw.js` y el manifest), más la prueba en vivo con DevTools y en el teléfono |
| Infraestructura | Instalar la app exige **HTTPS** en producción (`localhost` está exento en desarrollo). El despliegue de referencia ya pone nginx delante; debe tener TLS |

## Alternativas

| Alternativa | A favor | En contra |
| --- | --- | --- |
| **`vite-plugin-pwa` (Workbox), modo `prompt`** (recomendada) | Genera el manifest y el service worker desde el build, con la lista de archivos con hash; limpia cachés viejas; trae el hook de React para avisar de la versión nueva | Una dependencia de desarrollo nueva |
| Service worker escrito a mano | Sin dependencia | Hay que mantener la lista de archivos, el versionado y la limpieza; es fácil dejar una versión vieja pegada |
| Solo manifest | Mínimo | No abre sin red; la instalación queda incompleta en Chrome; no hay aviso de actualización |
| Modo `autoUpdate` | El usuario no tiene que hacer nada | Recarga la página sola: puede borrar una venta o compra a medio escribir |

## Implementación recomendada

1. **Dependencia:** `vite-plugin-pwa` como `devDependency` (solo actúa en el build), en la versión 1.x compatible con Vite 7.
2. **Caché solo de la cáscara (precache):** `js, css, html, svg, png, woff2` del build. **Sin `runtimeCaching`.** Las navegaciones responden `index.html` desde la caché, salvo `/api/` y `/socket.io/`, que quedan excluidas del fallback.
3. **Actualización con aviso (`registerType: 'prompt'`):** al detectar una versión nueva, un toast persistente dice "Hay una versión nueva de la aplicación" con el botón "Actualizar". Además, se busca una versión nueva cada hora mientras la app está abierta.
4. **Sin conexión:** un aviso fijo arriba del contenido mientras `navigator.onLine` sea `false`. Las peticiones siguen fallando con los mensajes de error que ya existen.
5. **Manifest:** nombre `Insumos Médicos`, nombre corto `Insumos`, `display: standalone`, `lang: es`, `theme_color` `#0277BD` (primary.main del tema claro, DEC-038), `background_color` `#FFFFFF`, `start_url` y `scope` según la base de Vite.
6. **Íconos:** se generan una vez desde `client/public/images/logo.svg` (512×512) con `@vite-pwa/assets-generator` por `npx`, sin instalarlo: 64, 192, 512, 512 *maskable* y el 180 de Apple. Cuando se suba el logo de la empresa, se regeneran desde él.
7. **Servidor:** `sw.js`, `registerSW.js` y `manifest.webmanifest` se sirven con `no-cache`, para que una versión publicada llegue enseguida y no después de la hora de `maxAge`.
8. **Desarrollo:** el service worker queda **apagado** en `npm run dev` (evita cachés que confundan mientras se programa). Se prueba con `npm run build` + `npm run preview`, que gana el proxy de `/api` y `/socket.io`.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Datos sensibles en la caché del equipo | Sin `runtimeCaching`: solo archivos del build. DEC-042 lo vuelve regla; la ficha de verificación revisa Cache storage |
| Una versión vieja "pegada" en los equipos | `no-cache` en `sw.js` y búsqueda de actualización cada hora; `cleanupOutdatedCaches` |
| Recarga en medio de un formulario | Modo `prompt`: la recarga la decide el usuario |
| Una petición a `/api/...` por navegación (abrir el enlace de un PDF) respondida con `index.html` | Exclusión de `/api/` y `/socket.io/` en `navigateFallbackDenylist` |
| Instalación imposible en producción sin HTTPS | Requisito del despliegue; anotado en STACK.md |
| Logo de Dandelion como ícono | Licencia por proyecto (DEC-038). Los íconos se regeneran con el logo de la empresa cuando exista |
| CSP de `helmet` bloquea el service worker | `worker-src` y `manifest-src` caen a `'self'`; el registro va dentro del bundle, sin script en línea. Se verifica en la consola |

## Tests necesarios

- Servidor: `spaCache.utils.test.js` (los tres archivos llevan `no-cache`; un `.js` con hash no se toca).
- Cliente: `npm run lint` y `npm run build` (el build debe listar `sw.js` y `manifest.webmanifest`).
- En vivo: DevTools → Application (Manifest sin errores; service worker *activated*; Cache storage sin `/api`), Lighthouse instalable, casilla Offline (abre con el aviso), nueva versión (aparece "Actualizar"), teléfono Android por `chrome://inspect` → Port forwarding a 360/390 px.

## Documentación a actualizar

DEC-042 (nueva) e índice de `decisiones/` · `PROJECT_STATE.md` · `STACK.md` (dependencia, comandos y cómo probar en el teléfono) · `FRONTEND_STANDARD.md` (enlace a DEC-042).

## Desglose en tareas

Ver [`DESGLOSE_PWA.md`](DESGLOSE_PWA.md): T1 íconos e `index.html` → T2 plugin, manifest y ficha DEC-042 (va con el código que la cumple, por el test guardián de fichas DEC) → T3 avisos (versión nueva y sin conexión); T4 encabezados del servidor en paralelo; T5 documentación y prueba en vivo al final.

## Requiere aprobación explícita

**Sí:** agrega una dependencia (`vite-plugin-pwa`) y cambia la arquitectura del cliente (un service worker controla las navegaciones).
