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
| Baja | `overrides: { effect: "3.22.5" }` en `server/package.json`: `prisma` 7.10.1 fija `effect@3.20.0` (ReDoS, GHSA-7589-6fvf-x4pw). Solo afecta al CLI y a su propia config; quitar el override cuando Prisma suba `effect` | `server/package.json` | Sin el override, `npm audit` del CI falla | CI_STANDARD |
| Baja | `overrides: { unzipper: "0.12.5" }` en `server/package.json` (2026-12-07): `exceljs` 4.4.0, su última versión, pide `unzipper@^0.10.11` (Zip Slip, alta, <=0.12.3). `unzipper` solo se usa al **leer** xlsx; la app solo los escribe (los tests de exportación los leen y pasan). Quitar el override cuando `exceljs` suba `unzipper` | `server/package.json` | Sin el override, `npm audit` del CI falla | CI_STANDARD |
| Baja | `nodemon` arrastra `minimatch` con una vulnerabilidad moderada (GHSA-g3hv-75wg-m249); solo en desarrollo, no bloquea el CI | `server/package.json` | Revisar al actualizar `nodemon` | CI_STANDARD |
| Baja | `ws` fijado a 8.23.1 con `overrides` en `client/package.json`: `socket.io-client` 4.8 trae `engine.io-client` con `ws` 8.21 (aviso alto, GHSA-37g9-w4hg-h9qr). En el navegador no se usa `ws` (WebSocket nativo). Quitar el override cuando `engine.io-client` suba `ws` | `client/package.json` | Sin el override, `npm audit` del CI falla | DESGLOSE_NOTIFICACIONES_ETAPA_D |
| Baja | `exceljs` 4.4 arrastra `uuid` < 11.1.1 con una vulnerabilidad moderada (GHSA-w5hq-g745-h8pq, solo v3/v5/v6 con `buf`, que exceljs no usa así); no bloquea el CI | `server/package.json` | Revisar al actualizar `exceljs` | DEC-027 |
| Baja | `allowPublicKeyRetrieval=true` en la `DATABASE_URL` de desarrollo (MySQL 8+ sin TLS) | `server/.env` | Expone a un MITM la clave pública; en producción usar `?ssl=true` | DEC-037 |

## Funcionalidad abierta

| Prioridad | Qué | Dónde | Por qué importa | Origen |
| --- | --- | --- | --- | --- |
| Baja | Pantalla de consulta de la bitácora y política de retención | `app/` | La bitácora crece sin límite y solo se lee por SQL | ADR-0002 |
| Media | Los reportes (DEC-027) salen sin logo ni datos de la organización en el encabezado y el pie. Los parámetros de la empresa y las imágenes ya existen (`app/settings`, `companyImages.js`, 2026-12-02): falta usarlos en `export.service` | `common/services/export.service.js` | Reportes sin identidad de la empresa | DEC-027 |
| Baja | El logo, la firma y el QR de pago no se copian en cada cuenta de cobro (excepción a INV-B3, decisión P4): si cambian, un PDF viejo sale con los nuevos | `billing/documents`, `tbl_company_images` | Copiar ~1 MB por documento infla la BD; si hace falta, guardar una versión de la imagen y referenciarla | DESGLOSE_COBRO_ETAPA1 |
| Media | El número inicial de la cuenta de cobro es 6325 de forma provisional: el usuario confirma el real antes de emitir de verdad (Parámetros, "Primer número de cuenta de cobro") | `tbl_settings` id 17 | Un número equivocado descuadra la numeración con las cuentas hechas a mano | DESGLOSE_COBRO_ETAPA1 |
| Media | Revisar los productos cargados del portafolio con observaciones (147 de 270): vías o formas "SIN ESPECIFICAR", principios activos sin identificar, códigos con sufijo por repetidos, tipo cambiado por registro DM. 4 filas sin precio no se cargaron | `docs/info/carga/revision.csv` | Datos extraídos por heurística de texto libre | SPEC_CATALOGO_PRODUCTOS |
| Media | Carga inicial de existencias: 231 de los 262 lotes del portafolio ya están registrados con su vencimiento y existencia 0 (`server/scripts/importLots.js`, 2026-12-02); 20 tienen el lote o el vencimiento ilegible en los Word (`docs/info/carga/resultado_lotes.csv`, "REVISAR"). Faltan las cantidades y los costos. Entran como una compra de inventario inicial o un ajuste, con su propia spec | `inventory/` | Sin ella, las existencias empiezan en cero | SPEC_COMPRAS |
| Media | Órdenes de compra, recepciones parciales, pagos y cuentas por pagar, ajustes de inventario y devoluciones parciales al proveedor | `purchasing/`, `inventory/` | Fuera de la primera etapa de compras | SPEC_COMPRAS |
| Media | El listado de existencias calcula la existencia y el aviso en memoria sobre los lotes que dejan pasar los filtros del producto (cientos hoy). Con miles de lotes, pasarlo a una vista SQL con la suma de movimientos | `inventory/stock/stock.service.js` | Rendimiento del listado y de la exportación | DESGLOSE_COMPRAS |
| Media | La cámara del lector necesita HTTPS en producción (y no abre en desarrollo desde el celular por la IP de la red). Falta probar la pistola real del usuario: Enter al final y el separador GS1 | Despliegue, `BarcodeInput` | Sin HTTPS solo funciona la pistola | SPEC_COMPRAS |
| Baja | Imprimir etiquetas con código de barras para los productos que no lo traen | `admin/products` | Fuera de la primera etapa | SPEC_COMPRAS |
| Media | Un borrador de venta no reserva existencia: dos borradores pueden contar con las mismas unidades y el segundo despacho se rechaza (409 con la existencia). Si molesta en la operación, reservas por lote | `sales/sales`, `inventory/stock` | Sorpresa al despachar, nunca existencia negativa (INV-I1) | SPEC_VENTAS |
| Baja | Las notas crédito y débito no se envían por correo: solo la cuenta de cobro. El PDF de la nota se descarga y se manda a mano | `billing/documents` | Un paso manual cuando el cliente pide la nota | DESGLOSE_COBRO_ETAPA2, N14 |
| Media | La etapa 2 no lleva cartera: la cuenta muestra su total neto con las notas emitidas, pero no hay saldo ni aplicaciones. La etapa 3 crea `tbl_receivable_applications` y aplica las notas crédito ya emitidas | `billing/` | Sin estado de cuenta por cliente hasta la etapa 3 | DESGLOSE_COBRO_ETAPA2, N1 |
| Baja | El selector de clientes de la venta trae a lo sumo 100 clientes activos (`get_customers_select`). Con más clientes, búsqueda en el servidor como `ProductSearch` | `SaleDialog`, `partners/customers` | Un cliente fuera de los 100 no aparece | DESGLOSE_VENTAS |
| Baja | La variación de precios del inicio (`pagination_price_changes`) lee todas las líneas de compras confirmadas y pagina en memoria. Con miles de compras, agregar en SQL (última y penúltima compra por producto) | `admin/products/productPriceHistory.js` | Lentitud del inicio cuando crezcan las compras | SPEC_HISTORIAL_PRECIOS, decisión 9 |
| Baja | El inventario del inicio (valor, tramos de vencimiento, productos sin movimiento) suma los movimientos en SQL pero calcula el costo y pagina en memoria sobre todos los lotes con existencia (357 hoy). Con miles de lotes, guardar o calcular en SQL el costo promedio del lote | `app/dashboard/dashboardInventory.service.js` | Lentitud del inicio cuando crezcan los lotes | SPEC_TABLERO, fase 2 |
| Baja | El historial de precios no tiene gráfica: necesita una dependencia (`@mui/x-charts`) que se aprueba aparte | `PriceHistoryDialog` | Solo tablas con flechas | SPEC_HISTORIAL_PRECIOS, decisión 8 |
| Baja | Endpoints de `sales/sales` no previstos en la spec: `get_customer_addresses` (las direcciones activas del cliente para la venta; el detalle del cliente exige otro permiso) y `search_sale_products` (el buscador de la venta ofrece solo productos con existencia vendible a la fecha, y servicios) | `sales/sales` | Desviación documentada, no un problema | DESGLOSE_VENTAS |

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
