// El controller solo lee req y delega (ENDPOINT_STANDARD, paso 4). Si el usuario ve el costo
// (admin.products.editPrice) se decide aquí, desde req.user (SPEC_TABLERO, decisión 4).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { hasEffectivePermission } from "../../../common/services/effectivePermissions.service.js";
import { getGeneral, getMonthly, getRanking, getSummary, paginationInactiveCustomers, paginationSales } from "./dashboard.service.js";
import { getBillingSummary } from "./dashboardBilling.service.js";
import { getInventorySummary, paginationExpiryLots, paginationIdleProducts } from "./dashboardInventory.service.js";
import { getPurchasesRanking, getPurchasesSummary, paginationPurchases } from "./dashboardPurchases.service.js";
import { getReturnsRanking, getReturnsSummary, paginationReturns } from "./dashboardReturns.service.js";

const canSeeCostOf = (user) => hasEffectivePermission(user, PERMISSIONS.admin.products.editPrice);

/** Filtros de producto, cliente y grupo (SPEC_TABLERO, decisión 15), ya validados. */
const idsOf = ({ prdId, cusId, catId, braId, labId, munId }) => ({ prdId, cusId, catId, braId, labId, munId });

export const getSummaryController = async (req, res, next) => {
  try {
    const { from, to } = req.query;
    return res.status(200).json(await getSummary({ from, to, canSeeCost: await canSeeCostOf(req.user) }));
  } catch (err) {
    return next(err);
  }
};

export const getMonthlyController = async (req, res, next) => {
  try {
    const { from, to, metric } = req.query;
    return res.status(200).json(await getMonthly({ from, to, metric, ...idsOf(req.query), canSeeCost: await canSeeCostOf(req.user) }));
  } catch (err) {
    return next(err);
  }
};

export const getRankingController = async (req, res, next) => {
  try {
    const { from, to, month, dimension, metric, limit, compare } = req.query;
    return res
      .status(200)
      .json(await getRanking({ from, to, month, dimension, metric, limit, compare: compare === true, ...idsOf(req.query), canSeeCost: await canSeeCostOf(req.user) }));
  } catch (err) {
    return next(err);
  }
};

export const paginationSalesController = async (req, res, next) => {
  try {
    const { from, to, month, first, rows, page, limit } = req.body;
    return res.status(200).json(await paginationSales({ from, to, month, ...idsOf(req.body), first, rows, page, limit }));
  } catch (err) {
    return next(err);
  }
};

export const paginationInactiveCustomersController = async (req, res, next) => {
  try {
    const { days, first, rows, page, limit } = req.body;
    return res.status(200).json(await paginationInactiveCustomers({ days, first, rows, page, limit }));
  } catch (err) {
    return next(err);
  }
};

// — Fase 2 (SPEC_TABLERO, decisiones 12–23) —

/** Controller de solo lectura: lee lo validado con `pick` y responde lo que devuelve el service. */
const reader = (service, pick) => async (req, res, next) => {
  try {
    return res.status(200).json(await service(pick(req)));
  } catch (err) {
    return next(err);
  }
};

const pageOf = ({ first, rows, page, limit }) => ({ first, rows, page, limit });

export const getReturnsSummaryController = reader(getReturnsSummary, (req) => ({ from: req.query.from, to: req.query.to }));
export const getReturnsRankingController = reader(getReturnsRanking, ({ query }) => ({
  from: query.from,
  to: query.to,
  dimension: query.dimension,
  metric: query.metric,
  limit: query.limit,
}));
export const paginationReturnsController = reader(paginationReturns, ({ body }) => ({
  from: body.from,
  to: body.to,
  prdId: body.prdId,
  cusId: body.cusId,
  trrId: body.trrId,
  ...pageOf(body),
}));
export const getInventorySummaryController = reader(getInventorySummary, () => ({}));
export const paginationExpiryLotsController = reader(paginationExpiryLots, ({ body }) => ({ bucket: body.bucket, ...pageOf(body) }));
export const paginationIdleProductsController = reader(paginationIdleProducts, ({ body }) => ({ days: body.days, ...pageOf(body) }));
export const getPurchasesRankingController = reader(getPurchasesRanking, ({ query }) => ({ from: query.from, to: query.to, metric: query.metric, limit: query.limit }));
export const paginationPurchasesController = reader(paginationPurchases, ({ body }) => ({ from: body.from, to: body.to, supId: body.supId, ...pageOf(body) }));

// — Pestaña General (DESGLOSE_TABLERO_TABS, tareas 2 y 3) —

const periodOf = ({ query }) => ({ from: query.from, to: query.to });
export const getGeneralController = reader(getGeneral, periodOf);
export const getPurchasesSummaryController = reader(getPurchasesSummary, periodOf);
export const getBillingSummaryController = reader(getBillingSummary, periodOf);
