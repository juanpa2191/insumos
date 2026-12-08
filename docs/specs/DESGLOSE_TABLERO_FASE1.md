# Desglose en tareas: tablero de ventas, fase 1

**Propuesta aprobada:** [`SPEC_TABLERO.md`](SPEC_TABLERO.md), aprobada por el usuario el 2026-12-07.
**Clasificación:** consulta de solo lectura en un módulo nuevo `app/dashboard` (área `app` existente), más el inicio del cliente. Sin tablas nuevas.

| Tema | Decisión |
| --- | --- |
| Migración | `0042_seed_dashboard_sales_permission.sql`: `per_id` 4, `pag_id` 2, `app.dashboard.sales`, "Ver indicadores de ventas", al Administrador (`pro_id` 1) |
| Constante | `PERMISSIONS.app.dashboard = { view: 1, sales: 4 }`; igual en `server/prisma/seed.js` (permiso y `{ pag_id: 2, per_id: 4 }`) |
| Servidor | `server/src/modules/app/dashboard/`: `dashboardTerms.js` (reglas puras: periodo, meses, producto del mes, DTO), `dashboard.service.js` (`$queryRaw` con plantilla), `dashboard.validation.js`, `dashboard.controller.js`, `dashboard.routes.js`; montado en `main.routes.js` como `/app/dashboard` **antes** de `/app` |
| Costo | `hasEffectivePermission(req.user, 106)` en el controller → `canSeeCost` al service. Sin permiso, la respuesta no trae `margin` ni `marginPercent` |
| Cliente | Dependencias `react-apexcharts` y `apexcharts`; `hooks/useSchemePalette.js`; `api/requests/dashboardApi.js`; `views/dashboard/components/`: `SalesDashboard.jsx`, `SalesKpis.jsx`, `MonthlySalesChart.jsx`, `RankingChart.jsx`, `TopProductByMonth.jsx`, `InactiveCustomersCard.jsx`, `SalesDrillDialog.jsx`, `BarChart.jsx`, `dashboardOptions.js`; `DashboardPage` muestra el tablero con `app.dashboard.sales` y la tarjeta de precios con `admin.products.priceHistory` |

## Orden

| # | Tarea | Capa | Verificación |
| --- | --- | --- | --- |
| 1 | Migración 0042, constante, `seed.js` | BD | Test guardián de catálogos contra migraciones |
| 2 | `dashboardTerms.js` + tests; service, validación, controller, rutas + tests | Servidor | `npm run lint && npm test` |
| 3 | Dependencias, hook de paleta, API del cliente, componentes, página | Cliente | `npm run lint && npm run build` |
| 4 | `PROJECT_STATE`, `migrations/README`, `STACK` | Docs | — |

**Verificación final:** lo anterior y prueba en vivo con ventas de prueba (a 360/390 px), que se borran al terminar.
