# Estado del proyecto

> Se actualiza cuando un cambio altera lo que está hecho, lo que falta o lo que está pendiente de decidir. No es un README: el detalle está en los documentos enlazados.

**Última actualización:** 2026-12-02.

## En una línea

**Insumos Médicos**: compra de insumos médicos a proveedores y venta y entrega a clientes empresa (B2B). Base de seguridad completa (Dandelion + Express + Prisma + MySQL); maestros, compras, inventario base, ventas (despacho) y la cuenta de cobro con su PDF construidos; notas, pagos y cartera por construir.

## Arquitectura

Ver [`ARCHITECTURE.md`](ARCHITECTURE.md). Inventario y comandos: [`STACK.md`](STACK.md).

## Implementado — CONFIRMADO

Verificado en el código, con tests unitarios y en vivo contra MySQL 26.7 (2026-12-01). El catálogo de productos y los parámetros: tests unitarios, lint y build; la prueba en vivo está pendiente (ver "Parcial").

| Área | Qué hay | Referencia |
| --- | --- | --- |
| Arranque | `npm run dev` crea `server/.env` con secretos generados, la BD, aplica `bdtemplate.sql` + migraciones (registradas con su huella), siembra catálogos y el primer administrador; verifica el catálogo de estados | DEC-037, DEC-025, DEC-011 |
| Autenticación | Login con bloqueo progresivo por cuenta y respuesta uniforme; access 15 min + refresh 7 días rotado con gracia de 30 s y detección de reuso; varias sesiones; logout; cambio de la propia contraseña (cierra las demás sesiones); tokens solo en cookies httpOnly | ADR-0001, DEC-002, DEC-003 |
| Autorización | Permisos por perfil más excepciones por usuario que conceden o niegan; `requirePermission` en todas las rutas de negocio; catálogo servido al cliente; menú armado desde `tbl_pages` según el permiso efectivo | ADR-0003, DEC-026 |
| Auditoría | Seis columnas de autoría con FK, eliminación lógica con evidencia, bitácora en la misma transacción, eventos de seguridad | ADR-0002, DEC-006, DEC-007, DEC-008 |
| Integridad | `withTransaction` / `withLockedTransaction` (REPEATABLE READ, bloqueo primero, orden fijo, 3 s), reintento acotado en idempotentes, idempotencia por clave (probado con 4 envíos simultáneos: 1 registro) | ADR-0004, DEC-012, DEC-015, DEC-016 |
| Errores | Traducción única de errores de BD con las formas reales del adapter; mensajes de `UNIQUE` declarados | DEC-015, DEC-036 |
| Listados | `paginate` con tope de 100, filtros en `AND`, orden por lista blanca, conteos por estado; desplegables de filtro con los valores que hay en los datos y dependientes entre sí (productos, clientes, proveedores) | DEC-013, DEC-022, DEC-040 |
| Módulos | `auth`, `app/general` (menú), `app/health`, `security/users`, `security/profiles`, `security/permissions` | [`ARCHITECTURE.md`](ARCHITECTURE.md), "Módulos base" |
| Catálogo de productos | `admin/products` (7 tipos, datos de medicamento, IVA, varios códigos de barras por producto normalizados a GTIN-14, exportación a Excel y PDF) y 6 catálogos del patrón maestro: categorías, marcas, laboratorios, presentaciones, formas farmacéuticas, vías de administración | [Spec](../docs/specs/SPEC_CATALOGO_PRODUCTOS.md), DEC-039, DEC-020, DEC-021, DEC-027 |
| Clientes | `partners/customers`: tipo de documento (NIT, CC, CE, pasaporte) con DV calculado por el servidor, tipo de persona, solicitante, varias direcciones de entrega con una principal en un municipio DANE (DIVIPOLA: 33 departamentos, 1.122 municipios), exportación a Excel y PDF. Probado en vivo por API el 2026-12-01; la pantalla, con lint y build | [Spec](../docs/specs/SPEC_CLIENTES.md), [desglose](../docs/specs/DESGLOSE_CLIENTES.md) |
| Proveedores | `partners/suppliers`: mismos datos de identificación que el cliente, una dirección con municipio DANE, exportación. Tipos de documento y DIVIPOLA compartidos en `partners/references`. No se elimina un proveedor con compras. Probado en vivo por API el 2026-12-01 | [Spec](../docs/specs/SPEC_PROVEEDORES.md) |
| Compras | `purchasing/purchases`: primer workflow (borrador → confirmada → anulada con motivo), factura del proveedor con su prefijo, líneas con costo + IVA, lote, vencimiento y seriales; confirmar hace entrar la mercancía y deja el último costo por proveedor; anular la retira si sigue en existencia. Lector de códigos con pistola y cámara (GS1 llena lote y vencimiento); la línea propone el último lote recibido del producto y despliega los ya recibidos. Probado en vivo por API y en el navegador a 360, 390 y 1440 px el 2026-12-01 | [Spec](../docs/specs/SPEC_COMPRAS.md), [desglose](../docs/specs/DESGLOSE_COMPRAS.md) |
| Inventario base | `inventory/stock`: lotes, kardex con movimientos con signo (la existencia se calcula), seriales; pantalla de existencias con aviso de vencimiento y kardex, exportación | [Spec](../docs/specs/SPEC_COMPRAS.md) |
| Ventas | `sales/sales`: workflow borrador → despachada → anulada con motivo; cliente y dirección de entrega (las direcciones usadas se desactivan, no se borran); lote propuesto por FEFO y editable, la línea se parte cuando un lote no alcanza; no se despacha un lote vencido a la fecha de la venta; sin IVA hoy (columnas listas); despachar saca la mercancía (`SALE`) y guarda el costo promedio del lote; anular la devuelve (`SALE_CANCEL`); lector de códigos; exportación. Probado en vivo por API el 2026-12-02 (existencia insuficiente, reintento idempotente, anulación, kardex); la pantalla, con lint y build: **falta la prueba en el navegador a 360/390 px** | [Spec](../docs/specs/SPEC_VENTAS.md), [desglose](../docs/specs/DESGLOSE_VENTAS.md) |
| Precio de venta y ganancia | El precio de venta y el porcentaje de ganancia (sobre el costo sin IVA, el precio redondeado a peso) se cambian desde la línea de la compra (pasan al producto al confirmar) y de la venta (con la casilla, al despachar), con cajas enlazadas que calcula el servidor y bitácora del producto; permiso `admin.products.editPrice` (106), que también muestra el costo del lote en la venta. Probado en vivo por API el 2026-12-02 con el producto 35; la pantalla, con lint y build: **falta la prueba en el navegador a 360/390 px** | [Spec](../docs/specs/SPEC_PRECIO_GANANCIA.md), [desglose](../docs/specs/DESGLOSE_PRECIO_GANANCIA.md) |
| Historial de precios | Por producto: el costo de cada compra confirmada (ponderado si trae varios lotes) con su variación frente a la anterior, y cada cambio del precio de venta con su origen (producto, compra o venta) leído de la bitácora; desde el listado de productos y la tarjeta "Variación de precios" del inicio. Consulta de solo lectura, permiso `admin.products.priceHistory` (107). Probado en vivo por API el 2026-12-02; la pantalla, con lint y build: **falta la prueba en el navegador a 360/390 px** | [Spec](../docs/specs/SPEC_HISTORIAL_PRECIOS.md), [desglose](../docs/specs/DESGLOSE_HISTORIAL_PRECIOS.md) |
| Cuenta de cobro (cobro, etapa 1) | `billing/documents`: se emite desde una venta despachada (una vigente por venta), número propio desde el parámetro "Primer número de cuenta de cobro" (**6325, provisional**) bajo bloqueo, copias del emisor, el cliente (dirección de la venta) y las líneas; PDF con el formato de la muestra (CC 6324): encabezado, total en letras, forma de pago, observación legal, firma, cuenta bancaria, QR y "ANULADA" si se anula; anular con motivo; una venta con cuenta vigente no se anula. Desde el detalle y el listado de ventas, y la pantalla "Cuentas de cobro" (menú Cobro). Permisos 600–602. Probado en vivo por API el 2026-12-02 (emisión, reintento idempotente, doble emisión 409, anular venta con cuenta 409, PDF, imágenes, anulación y nueva emisión); las cuentas de prueba se borraron. La pantalla, con lint y build: **falta la prueba en el navegador a 360/390 px** | [Spec](../docs/specs/SPEC_COBRO.md), [desglose](../docs/specs/DESGLOSE_COBRO_ETAPA1.md) |
| Parámetros generales | `app/settings`: umbral del aviso de vencimiento (6 meses, editable); datos de la empresa para la cuenta de cobro (emisor, NIT, textos, forma de pago, cuenta bancaria, primer número), agrupados; logo, firma y QR de pago como imagen PNG/JPG de hasta 500 KB guardada en la BD (`tbl_company_images`). **Falta subir las tres imágenes** | Spec del catálogo, DESGLOSE_COBRO_ETAPA1 |
| Datos reales | 270 productos del portafolio cargados por los services (`server/scripts/importPortfolio.js`, extractor en `docs/info/carga/`), con 6 catálogos poblados; 231 lotes del portafolio con su vencimiento, sin existencia (`server/scripts/importLots.js`, resultado en `docs/info/carga/resultado_lotes.csv`: 20 por revisar a mano) | `docs/info/carga/revision.csv` |
| Cliente | Diseño Dandelion (Mint) en claro y oscuro por usuario; login; inicio; usuarios y perfiles con filtros, pestañas por estado, tabla/tarjetas, diálogos, confirmación, asignación de permisos | DEC-038, DEC-029, FRONTEND_STANDARD |
| Tests | Servidor: 41 suites, 395 tests (incluye guardianes de arquitectura, mayúsculas, punto flotante, fichas DEC y catálogos contra migraciones) | [`TESTING_STANDARD`](standards/TESTING_STANDARD.md) |
| CI | Lint, tests, build, BD armada con el aprovisionador y deriva de Prisma (`.github/workflows/ci.yml`) | DEC-030, DEC-035 |

## Parcial

| Área | Qué falta | Referencia |
| --- | --- | --- |
| Componentes del cliente | `MasterPage`, `MasterDialog`, `ExportButton` y los campos de `ui-component/forms` (calendarios en español, importes, porcentajes, selectores con búsqueda) existen y están probados en el navegador; las compras usan `DateField`, `MoneyField`, `PercentField` y `EditableList` (líneas en tabla editable, modal dividida estilo punto de venta). `RouteDialog` y los selectores en tiempo real se construyen con el primer módulo que los necesite. Las pantallas anteriores (productos, clientes, proveedores) todavía no usan `MoneyField` ni `SearchSelect` | [`FRONTEND_STANDARD`](standards/FRONTEND_STANDARD.md), "Estado en esta plantilla" |

## No implementado

| Área | Referencia |
| --- | --- |
| Módulos del dominio: notas crédito y débito, pagos y cartera (etapas 2 y 3 de [SPEC_COBRO](../docs/specs/SPEC_COBRO.md), aprobada); en compras, órdenes de compra y pagos; en inventario, ajustes y la carga inicial de existencias | DEC-039, `debt/TECHNICAL_DEBT.md` |
| Facturación electrónica (a futuro, convive con la cuenta de cobro) | DEC-039 |
| Recuperación de contraseña por correo (necesita `nodemailer` y `tbl_password_resets`) | DEC-004 |
| Socket.IO (tiempo real, refresco de selectores) | ARCHITECTURE, "Tiempo real" |
| Notificaciones | ARCHITECTURE, "Módulos base" |
| Envío de la cuenta de cobro por correo con plantilla (necesita `nodemailer` y SMTP) | `debt/TECHNICAL_DEBT.md` |
| Tareas programadas (`node-cron`) | ARCHITECTURE, "Procesos automáticos" |
| Páginas puntuales por usuario (`tbl_user_pages`) | ADR-0003 |

## ADR vigentes

| Estado | ADR |
| --- | --- |
| Aceptado | ADR-0001 (salvo recuperación por correo y MFA), ADR-0002, ADR-0003, ADR-0004 |

## Pendiente de decidir

| Tema | Por qué importa |
| --- | --- |
| Zona horaria local para PM2 y el CI | `TZ` del proceso (la BD siempre en UTC, DEC-009) |
