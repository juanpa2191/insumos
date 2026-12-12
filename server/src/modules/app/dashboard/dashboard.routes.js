// Tablero de ventas del inicio (docs/specs/SPEC_TABLERO.md): consultas de solo lectura, todas con
// app.dashboard.sales. El margen depende además de admin.products.editPrice (en el controller). Fase 2
// (decisión 12): el inventario con inventory.stock.view y las compras con purchasing.purchases.view.
import express from "express";
import { verifyToken } from "../../../common/middlewares/authjwt.middleware.js";
import { requirePermission } from "../../../common/middlewares/requirePermission.middleware.js";
import { validate } from "../../../common/middlewares/validate.middleware.js";
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import {
  getBillingSummarySchema,
  getGeneralSchema,
  getMonthlySchema,
  getPurchasesSummarySchema,
  getPurchasesRankingSchema,
  getReturnsRankingSchema,
  getReturnsSummarySchema,
  paginationExpiryLotsSchema,
  paginationIdleProductsSchema,
  paginationPurchasesSchema,
  paginationReturnsSchema,
  getRankingSchema,
  getSummarySchema,
  paginationInactiveCustomersSchema,
  paginationSalesSchema,
} from "./dashboard.validation.js";
import {
  getBillingSummaryController,
  getGeneralController,
  getInventorySummaryController,
  getPurchasesSummaryController,
  getMonthlyController,
  getPurchasesRankingController,
  getReturnsRankingController,
  getReturnsSummaryController,
  paginationExpiryLotsController,
  paginationIdleProductsController,
  paginationPurchasesController,
  paginationReturnsController,
  getRankingController,
  getSummaryController,
  paginationInactiveCustomersController,
  paginationSalesController,
} from "./dashboard.controller.js";

const P = PERMISSIONS.app.dashboard;
const STOCK = PERMISSIONS.inventory.stock.view;
const PURCHASES = PERMISSIONS.purchasing.purchases.view;
const BILLING = PERMISSIONS.billing.documents.view;
const routes = express.Router();

routes.get("/get_summary", verifyToken, requirePermission(P.sales), getSummarySchema, validate, getSummaryController);
routes.get("/get_general", verifyToken, requirePermission(P.sales), getGeneralSchema, validate, getGeneralController);
routes.get("/get_monthly", verifyToken, requirePermission(P.sales), getMonthlySchema, validate, getMonthlyController);
routes.get("/get_ranking", verifyToken, requirePermission(P.sales), getRankingSchema, validate, getRankingController);
routes.post("/pagination_sales", verifyToken, requirePermission(P.sales), paginationSalesSchema, validate, paginationSalesController);
routes.post(
  "/pagination_inactive_customers",
  verifyToken,
  requirePermission(P.sales),
  paginationInactiveCustomersSchema,
  validate,
  paginationInactiveCustomersController
);

routes.get("/get_returns_summary", verifyToken, requirePermission(P.sales), getReturnsSummarySchema, validate, getReturnsSummaryController);
routes.get("/get_returns_ranking", verifyToken, requirePermission(P.sales), getReturnsRankingSchema, validate, getReturnsRankingController);
routes.post("/pagination_returns", verifyToken, requirePermission(P.sales), paginationReturnsSchema, validate, paginationReturnsController);

routes.get("/get_inventory_summary", verifyToken, requirePermission(STOCK), getInventorySummaryController);
routes.post("/pagination_expiry_lots", verifyToken, requirePermission(STOCK), paginationExpiryLotsSchema, validate, paginationExpiryLotsController);
routes.post("/pagination_idle_products", verifyToken, requirePermission(STOCK), paginationIdleProductsSchema, validate, paginationIdleProductsController);

routes.get("/get_purchases_ranking", verifyToken, requirePermission(PURCHASES), getPurchasesRankingSchema, validate, getPurchasesRankingController);
routes.post("/pagination_purchases", verifyToken, requirePermission(PURCHASES), paginationPurchasesSchema, validate, paginationPurchasesController);

routes.get("/get_purchases_summary", verifyToken, requirePermission(PURCHASES), getPurchasesSummarySchema, validate, getPurchasesSummaryController);
routes.get("/get_billing_summary", verifyToken, requirePermission(BILLING), getBillingSummarySchema, validate, getBillingSummaryController);

export default routes;
