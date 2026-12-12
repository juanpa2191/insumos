# Desglose en tareas: tablero del inicio en pestañas (fase 3)

**Propuesta aprobada:** el usuario, 2026-12-11. El inicio pasa a tres pestañas (General · Inventario · Clientes y proveedores); el rango de fechas va en el header de la app, solo en el inicio; se elimina el selector valor/unidades; la vista principal tiene solo tarjetas y gráficas, y las tablas y listas aparecen únicamente en la ventana de detalle (drill-down) al tocar una tarjeta o una gráfica. Respuestas del usuario: "facturas registradas" son tres tarjetas separadas (compras confirmadas, ventas despachadas, cuentas de cobro emitidas); en vez de "ventas brutas/netas", **margen bruto** y **promedio por venta**; las compras entran al tablero por **fecha de confirmación**; el producto más vendido de Inventario se mide **por unidades**.
**Clasificación:** refactor de pantalla con dos consultas nuevas de solo lectura y un arreglo (bug). Sin cambios de BD ni permisos nuevos.

Reglas de todas las fichas: [`SPEC_TABLERO`](SPEC_TABLERO.md) (decisiones 1–23 y 24–30, que agrega este desglose), [`ENDPOINT_STANDARD`](../../engineering/standards/ENDPOINT_STANDARD.md), [`DESIGN_SYSTEM`](../../engineering/standards/DESIGN_SYSTEM.md) ("Gráficos": un gráfico sin lista al lado lleva descripción accesible y cada cifra abre su detalle), [`FRONTEND_STANDARD`](../../engineering/standards/FRONTEND_STANDARD.md), DEC-001 (`$queryRaw` de plantilla), DEC-024 (importes como texto). Teléfono primero: 360 y 390 px, áreas táctiles de 44 px.

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Compras del tablero por fecha de confirmación | — | Servidor |
| 2 | `get_general`: ventas por día y venta más grande | — | Servidor |
| 3 | `get_purchases_summary` y `get_billing_summary` | 1 | Servidor |
| 4 | Periodo en la URL y botón de fechas en el header; fuera la métrica | — | Cliente |
| 5 | Pestañas y pestaña General | 2, 3, 4 | Cliente |
| 6 | Pestaña Inventario | 4 | Cliente |
| 7 | Pestaña Clientes y proveedores | 4 | Cliente |
| 8 | Documentación | 1–7 | Docs |

---

## Tarea 1 — Compras del tablero por fecha de confirmación

| | |
| --- | --- |
| **Objetivo** | `get_purchases_ranking` y `pagination_purchases` filtran y ordenan por el día de confirmación, no por `pur_invoice_date` (desde la migración 0043 es la "Fecha de pago") |
| **Archivos** | `server/src/modules/app/dashboard/dashboardPurchases.service.js`, `server/test/modules/app/dashboard/dashboardPhase2.test.js` |
| **No tocar** | El módulo `purchasing/purchases` |
| **Datos concretos** | SQL: `DATE(pu.pur_confirmed_at) BETWEEN ${from} AND ${to}` (UTC, como `todayText`, DEC-009). Prisma: `pur_confirmed_at: { gte: <from>T00:00:00.000Z, lte: <to>T23:59:59.999Z }`, orden `pur_confirmed_at desc, pur_id desc`. La salida `date` pasa a ser el día de confirmación |

**Criterios:** una compra confirmada hoy con fecha de pago futura aparece en el rango de hoy; los tests prueban la columna nueva.

## Tarea 2 — `GET /get_general` (permiso 4)

| | |
| --- | --- |
| **Objetivo** | Serie diaria del periodo y la venta individual más grande |
| **Archivos** | `dashboard.service.js`, `dashboardTerms.js` (`dailySeries`, `daysBetweenList`), `dashboard.validation.js` (`getGeneralSchema` = periodo), `dashboard.controller.js`, `dashboard.routes.js`, `client/src/api/requests/dashboardApi.js` (`getSalesGeneralAPI`), tests |
| **Copiar la forma de** | `getMonthly` |
| **Datos concretos** | Entrada `from`, `to`. Salida `{ days: [{ date, salesCount, value, units }], largestSale: { salId, number, date, customerName, value } \| null }`. Un día sin ventas va en cero. `value` neto de devoluciones, sin IVA (las mismas líneas de `linesFrom`). La venta más grande: la de mayor valor neto del periodo (empate: la más reciente) |

## Tarea 3 — `GET /get_purchases_summary` (300) y `GET /get_billing_summary` (600)

| | |
| --- | --- |
| **Archivos** | `dashboardPurchases.service.js`, `dashboardBilling.service.js` (nuevo, en la misma carpeta), validación, controller, rutas, `dashboardApi.js`, tests |
| **Datos concretos** | Compras: `{ purchasesCount, value, largestPurchase: { purId, number, invoiceNumber, supplierName, date, subtotal } \| null }`, compras confirmadas por día de confirmación (tarea 1), valor sin IVA (`pur_subtotal`). Cuentas de cobro: `{ issuedCount }`, documentos `CHARGE_ACCOUNT` en estado `ISSUED` (las anuladas no cuentan), por `bdo_issue_date` en el periodo, no eliminados |

## Tarea 4 — Periodo en la URL y botón en el header

| | |
| --- | --- |
| **Objetivo** | El periodo vive en `?from=AAAA-MM-DD&to=AAAA-MM-DD` del inicio (por defecto, los últimos 12 meses); el header muestra un botón con el rango **solo en `/dashboard`**, que abre un diálogo con `DateRangeField`. Se elimina el selector valor/unidades: todo se mide por valor |
| **Archivos** | `client/src/views/dashboard/useDashboardPeriod.js` (nuevo), `client/src/views/dashboard/components/DashboardPeriodButton.jsx` (nuevo), `client/src/layout/MainLayout/Header/Header.jsx`, `DashboardPage.jsx`; se borra `components/DashboardFilters.jsx` |
| **Datos concretos** | Botón: en `sm` y más, ícono de calendario + "1 dic 2025 – 11 dic 2026"; en el teléfono, solo el ícono con `aria-label="Cambiar el rango de fechas: …"`. Un rango inválido no se aplica. El cambio de rango conserva `tab` y quita `drill` |

## Tarea 5 — Pestañas y pestaña General

| | |
| --- | --- |
| **Archivos** | `DashboardPage.jsx`, `components/GeneralTab.jsx`, `components/LineChart.jsx`, `components/TopRankingDialog.jsx` (la lista con flechas que hoy está en `TopTrendCard`), `components/Kpi.jsx`, `useDrillPath.js`, `dashboardOptions.js`, `SalesDrillDialog.jsx`; se borra `TopTrendCard.jsx` |
| **Datos concretos** | Pestañas en `?tab=general\|inventory\|partners`; cada una se ve si el usuario tiene algún permiso de lo que contiene. General (por permiso): producto más vendido (4), cliente que más compra (4), venta más grande (4), compra más grande (300), ventas despachadas (4), compras confirmadas (300), cuentas de cobro emitidas (600; abre en la ventana las cuentas vigentes del periodo con `pagination_documents`, sin ir a otra pantalla), ventas netas (4), margen bruto (4 + 106), promedio por venta (4); gráficas "Ventas por día" (número) y "Valor vendido por día" (4). Tocar un día abre el drill-down con el paso `day:AAAA-MM-DD` (periodo de ese día → productos → clientes → ventas) |

## Tarea 6 — Pestaña Inventario

Tarjetas: producto más vendido **por unidades** (4, abre los 10 primeros con su tendencia), productos sin movimiento (400, cuenta de 90 días; abre la tabla con el selector de días), valor del inventario, dinero en riesgo (abre los tramos), bajo el mínimo (abre Existencias). Gráfica: inventario por vencimiento (tocar un tramo abre sus lotes). Sin listas en la vista principal.

## Tarea 7 — Pestaña Clientes y proveedores

Tarjetas: cliente que más compra (4), proveedor al que más se compra (300), devoluciones (4), clientes que dejaron de comprar (4, cuenta de 60 días), variación de precios (107). Después, gráficas: ventas por mes, ventas por grupo, compras por proveedor, devoluciones. Cada gráfica tiene "Ver lista" (abre la lista en la ventana) y cada barra abre su detalle.

## Tarea 8 — Documentación

`SPEC_TABLERO` (decisiones 24–30), `PROJECT_STATE`.
