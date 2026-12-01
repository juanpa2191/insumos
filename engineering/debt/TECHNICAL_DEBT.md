# Deuda técnica

> Lista única. Formato y reglas en [`README.md`](README.md). Revisada contra el código de la plantilla el 2026-12-01.

## Despliegue

Migraciones que deben ir antes, junto con, o una sola vez respecto del código que las usa.

| Prioridad | Qué | Dónde | Por qué importa | Origen |
| --- | --- | --- | --- | --- |
| | | | | |

## Seguridad

| Prioridad | Qué | Dónde | Por qué importa | Origen |
| --- | --- | --- | --- | --- |
| Media | El usuario de BD de la aplicación puede hacer `UPDATE`/`DELETE` sobre la bitácora | Privilegios de MySQL | SEC-12 queda como convención | ADR-0002 |
| Media | MFA no implementado | `auth/` | Con varias sesiones, un login no autorizado no cierra la sesión legítima | ADR-0001 |
| Baja | No hay test que recorra todas las rutas buscando `requirePermission` | `server/test/` | SEC-03 queda como convención | ADR-0003 |
| Media | Recuperación de contraseña por correo no implementada: un usuario que olvida la suya depende de un administrador | `auth/` | ADR-0001, decisión 8, sin cumplir | DEC-004 |
| Baja | `overrides: { effect: "3.22.5" }` en `server/package.json`: `prisma` 7.10.1 fija `effect@3.20.0` (ReDoS, GHSA-7589-6fvf-x4pw). Solo afecta al CLI y a su propia config; quitar el override cuando Prisma suba `effect` | `server/package.json` | Sin el override, `npm audit` del CI falla | CI_STANDARD |
| Baja | `nodemon` arrastra `minimatch` con una vulnerabilidad moderada (GHSA-g3hv-75wg-m249); solo en desarrollo, no bloquea el CI | `server/package.json` | Revisar al actualizar `nodemon` | CI_STANDARD |
| Baja | `exceljs` 4.4 arrastra `uuid` < 11.1.1 con una vulnerabilidad moderada (GHSA-w5hq-g745-h8pq, solo v3/v5/v6 con `buf`, que exceljs no usa así); no bloquea el CI | `server/package.json` | Revisar al actualizar `exceljs` | DEC-027 |
| Baja | `allowPublicKeyRetrieval=true` en la `DATABASE_URL` de desarrollo (MySQL 8+ sin TLS) | `server/.env` | Expone a un MITM la clave pública; en producción usar `?ssl=true` | DEC-037 |

## Funcionalidad abierta

| Prioridad | Qué | Dónde | Por qué importa | Origen |
| --- | --- | --- | --- | --- |
| Baja | Pantalla de consulta de la bitácora y política de retención | `app/` | La bitácora crece sin límite y solo se lee por SQL | ADR-0002 |
| Baja | Socket.IO, notificaciones y cron no están en la plantilla | `server/`, `client/` | Se construyen al primer módulo que los necesite | PROJECT_STATE |
| Media | Los reportes (DEC-027) salen sin logo ni datos de la organización en el encabezado y el pie | `common/services/export.service.js` | Se completan cuando existan los parámetros de la empresa (`billing/`) | DEC-027 |
| Media | `deleteProduct` no rechaza un producto con lotes o movimientos: todavía no existe el inventario | `admin/products/products.service.js` | Spec del catálogo, regla 2: se agrega con `inventory/` | SPEC_CATALOGO_PRODUCTOS |
| Media | Revisar los productos cargados del portafolio con observaciones (147 de 270): vías o formas "SIN ESPECIFICAR", principios activos sin identificar, códigos con sufijo por repetidos, tipo cambiado por registro DM. 4 filas sin precio no se cargaron | `docs/info/carga/revision.csv` | Datos extraídos por heurística de texto libre | SPEC_CATALOGO_PRODUCTOS |
| Media | Lotes y vencimientos del portafolio (262) guardados en `docs/info/carga/lotes.csv` sin cargar: no existe el inventario | `inventory/` | Se cargan con el inventario, junto con las cantidades y los costos | SPEC_CATALOGO_PRODUCTOS |
| Media | Plantilla de correo de la cuenta de cobro y su envío al correo del cliente (`cus_email`), con el PDF adjunto. Necesita `nodemailer`, una cuenta SMTP y sus variables de entorno (dependencia nueva, con aprobación); sirve también para la recuperación de contraseña (DEC-004) | `billing/`, `common/services/` | Hoy la cuenta de cobro se envía a mano; el correo del cliente queda opcional hasta entonces | SPEC_CLIENTES |
| Media | Las direcciones de entrega se borran físicamente al quitarlas del cliente; cuando `sales/` las referencie, la FK lo impedirá y el service deberá desactivarlas | `partners/customers/customers.service.js` | Un despacho no puede perder su dirección | SPEC_CLIENTES |

## Deriva entre código y documentos

| Prioridad | Qué | Dónde | Por qué importa | Origen |
| --- | --- | --- | --- | --- |
| | | | | |

## Calidad y tests

| Prioridad | Qué | Dónde | Por qué importa | Origen |
| --- | --- | --- | --- | --- |
| Media | El cliente no tiene runner de tests | `client/` | La verificación del cliente es lint, build y prueba manual | TESTING_STANDARD |
| Baja | Sin pruebas automáticas de punta a punta (navegador) | `client/` | La verificación del 2026-12-01 fue con Chrome headless a mano | TESTING_STANDARD |
| Baja | `requiredText` y `requiredId` arman "<label> es requerido." sin concordancia: con labels femeninos sale "La dirección es requerido." (también "La categoría es requerido." en productos) | `server/src/common/utils/validation.utils.js` | Mensaje al usuario final con error gramatical; corregirlo toca todos los módulos | SPEC_PROVEEDORES |
| Baja | Bundle principal del cliente de ~780 kB (250 kB gzip) | `client/vite.config.js` | Primera carga más lenta; separar vendor (`manualChunks`) si crece | — |

## Limpieza

| Prioridad | Qué | Dónde | Por qué importa | Origen |
| --- | --- | --- | --- | --- |
| — | Sin vestigios: el cliente se escribió desde cero sobre el diseño de Dandelion (DEC-038) | — | — | — |
