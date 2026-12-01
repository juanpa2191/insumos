# Estado del proyecto

> Se actualiza cuando un cambio altera lo que está hecho, lo que falta o lo que está pendiente de decidir. No es un README: el detalle está en los documentos enlazados.

**Última actualización:** 2026-12-01.

## En una línea

**Insumos Médicos**: compra de insumos médicos a proveedores y venta y entrega a clientes empresa (B2B). Base de seguridad completa (Dandelion + Express + Prisma + MySQL); módulos del dominio por construir.

## Arquitectura

Ver [`ARCHITECTURE.md`](ARCHITECTURE.md). Inventario y comandos: [`STACK.md`](STACK.md).

## Implementado — CONFIRMADO

Verificado en el código, con tests unitarios y en vivo contra MySQL 26.7 (2026-12-01).

| Área | Qué hay | Referencia |
| --- | --- | --- |
| Arranque | `npm run dev` crea `server/.env` con secretos generados, la BD, aplica `bdtemplate.sql` + migraciones (registradas con su huella), siembra catálogos y el primer administrador; verifica el catálogo de estados | DEC-037, DEC-025, DEC-011 |
| Autenticación | Login con bloqueo progresivo por cuenta y respuesta uniforme; access 15 min + refresh 7 días rotado con gracia de 30 s y detección de reuso; varias sesiones; logout; cambio de la propia contraseña (cierra las demás sesiones); tokens solo en cookies httpOnly | ADR-0001, DEC-002, DEC-003 |
| Autorización | Permisos por perfil más excepciones por usuario que conceden o niegan; `requirePermission` en todas las rutas de negocio; catálogo servido al cliente; menú armado desde `tbl_pages` según el permiso efectivo | ADR-0003, DEC-026 |
| Auditoría | Seis columnas de autoría con FK, eliminación lógica con evidencia, bitácora en la misma transacción, eventos de seguridad | ADR-0002, DEC-006, DEC-007, DEC-008 |
| Integridad | `withTransaction` / `withLockedTransaction` (REPEATABLE READ, bloqueo primero, orden fijo, 3 s), reintento acotado en idempotentes, idempotencia por clave (probado con 4 envíos simultáneos: 1 registro) | ADR-0004, DEC-012, DEC-015, DEC-016 |
| Errores | Traducción única de errores de BD con las formas reales del adapter; mensajes de `UNIQUE` declarados | DEC-015, DEC-036 |
| Listados | `paginate` con tope de 100, filtros en `AND`, orden por lista blanca, conteos por estado | DEC-013, DEC-022 |
| Módulos | `auth`, `app/general` (menú), `app/health`, `security/users`, `security/profiles`, `security/permissions` | [`ARCHITECTURE.md`](ARCHITECTURE.md), "Módulos base" |
| Cliente | Diseño Dandelion (Mint) en claro y oscuro por usuario; login; inicio; usuarios y perfiles con filtros, pestañas por estado, tabla/tarjetas, diálogos, confirmación, asignación de permisos | DEC-038, DEC-029, FRONTEND_STANDARD |
| Tests | Servidor: 15 suites, 72 tests (incluye guardianes de arquitectura, mayúsculas, punto flotante, fichas DEC y catálogos contra migraciones) | [`TESTING_STANDARD`](standards/TESTING_STANDARD.md) |
| CI | Lint, tests, build, BD armada con el aprovisionador y deriva de Prisma (`.github/workflows/ci.yml`) | DEC-030, DEC-035 |

## Parcial

| Área | Qué falta | Referencia |
| --- | --- | --- |
| Componentes del cliente | `MasterPage`, `SearchSelect`, `MoneyField`, `DateField`, `FormSection`, `RouteDialog`… se construyen con el primer módulo que los necesite | [`FRONTEND_STANDARD`](standards/FRONTEND_STANDARD.md), "Estado en esta plantilla" |

## No implementado

| Área | Referencia |
| --- | --- |
| Módulos del dominio: catálogos de insumos, proveedores y clientes, compras, inventario por lote, ventas y cuentas de cobro | DEC-039 |
| Facturación electrónica (a futuro, convive con la cuenta de cobro) | DEC-039 |
| Recuperación de contraseña por correo (necesita `nodemailer` y `tbl_password_resets`) | DEC-004 |
| Socket.IO (tiempo real, refresco de selectores) | ARCHITECTURE, "Tiempo real" |
| Notificaciones | ARCHITECTURE, "Módulos base" |
| Tareas programadas (`node-cron`) | ARCHITECTURE, "Procesos automáticos" |
| Reportes Excel / PDF | DEC-027 |
| Patrón de catálogos (`defineMaster` / `MasterPage`) | DEC-020, DEC-021 |
| Aritmética monetaria (`money.utils.js`) | DEC-024 |
| Páginas puntuales por usuario (`tbl_user_pages`) | ADR-0003 |

## ADR vigentes

| Estado | ADR |
| --- | --- |
| Aceptado | ADR-0001 (salvo recuperación por correo y MFA), ADR-0002, ADR-0003, ADR-0004 |

## Pendiente de decidir

| Tema | Por qué importa |
| --- | --- |
| Zona horaria local para PM2 y el CI | `TZ` del proceso (la BD siempre en UTC, DEC-009) |
