# Desglose en tareas: tablero, fase 2

**Propuesta:** [`SPEC_TABLERO.md`](SPEC_TABLERO.md), "Fase 2" (decisiones 12–23). Sin migración ni permisos nuevos.

| # | Tarea | Capa | Archivos | Verificación |
| --- | --- | --- | --- | --- |
| 1 | Grupos: dimensiones y filtros nuevos en `linesFrom`, `get_ranking`, `get_monthly`, `pagination_sales` | Servidor | `dashboardTerms.js`, `dashboard.service.js`, `dashboard.validation.js`, controller + tests | `npm run lint && npm test` |
| 2 | Devoluciones: resumen, ranking, paginado | Servidor | `dashboardReturns.service.js` + validación, controller, rutas, tests | idem |
| 3 | Inventario: resumen con tramos, lotes del tramo, productos sin movimiento (permiso 400) | Servidor | `dashboardInventory.service.js` (usa `lotUnitCosts` de `inventory/stock/stockLedger.js`, `addMonthsText` de `stock.service.js`) + tests | idem |
| 4 | Compras por proveedor y sus compras (permiso 300) | Servidor | `dashboardPurchases.service.js` + tests | idem |
| 5 | Cliente: API, periodo y métrica en `DashboardPage`, tarjetas `SalesGroupsCard`, `ReturnsCard`, `InventoryDashboard`, `PurchasesCard`; pasos de grupo en el drill-down | Cliente | `dashboardApi.js`, `dashboardOptions.js`, `views/dashboard/components/` | `npm run lint && npm run build` |
| 6 | `PROJECT_STATE` | Docs | — | — |
