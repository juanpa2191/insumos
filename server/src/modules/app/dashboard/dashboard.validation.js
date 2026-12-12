// Validación del tablero de ventas (docs/specs/SPEC_TABLERO.md, "API"). Las fechas son AAAA-MM-DD; el
// rango y el mes los revisa resolvePeriod en dashboardTerms.js.
import { body, query } from "express-validator";
import { paginationRules } from "../../../common/utils/validation.utils.js";
import { DIMENSIONS, EXPIRY_BUCKET_KEYS, IDLE_DAYS, INACTIVE_DAYS, METRICS, RANKING_LIMIT, RETURN_DIMENSIONS } from "./dashboardTerms.js";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const isoDate = (chain, message) =>
  chain.isString().withMessage(message).trim().matches(DATE_PATTERN).withMessage(message).isISO8601({ strict: true }).withMessage(message);

const period = (location) => [
  isoDate(location("from"), "La fecha desde es requerida."),
  isoDate(location("to"), "La fecha hasta es requerida."),
];

const optionalId = (location, field, label) => location(field).optional({ values: "falsy" }).isInt({ min: 1 }).withMessage(`${label} no es válido.`).toInt();

const filters = (location) => [
  optionalId(location, "prdId", "El producto"),
  optionalId(location, "cusId", "El cliente"),
  optionalId(location, "catId", "La categoría"),
  optionalId(location, "braId", "La marca"),
  optionalId(location, "labId", "El laboratorio"),
  optionalId(location, "munId", "El municipio"),
];

const metric = query("metric").optional({ values: "falsy" }).isIn(Object.values(METRICS)).withMessage("La métrica debe ser valor o unidades.");

const month = (location) => location("month").optional({ values: "falsy" }).isString().trim().matches(MONTH_PATTERN).withMessage("El mes no es válido.");

export const getSummarySchema = [...period(query)];

/** Pestaña General y resúmenes de compras y cuentas de cobro (DESGLOSE_TABLERO_TABS, tareas 2 y 3). */
export const getGeneralSchema = [...period(query)];
export const getPurchasesSummarySchema = [...period(query)];
export const getBillingSummarySchema = [...period(query)];

export const getMonthlySchema = [...period(query), metric, ...filters(query)];

export const getRankingSchema = [
  ...period(query),
  metric,
  ...filters(query),
  month(query),
  query("dimension").isIn(Object.values(DIMENSIONS)).withMessage("La dimensión no es válida."),
  query("limit")
    .optional({ values: "falsy" })
    .isInt({ min: RANKING_LIMIT.min, max: RANKING_LIMIT.max })
    .withMessage(`El límite debe estar entre ${RANKING_LIMIT.min} y ${RANKING_LIMIT.max}.`)
    .toInt(),
  query("compare").optional({ values: "falsy" }).isIn(["true", "false"]).withMessage("La comparación debe ser true o false.").toBoolean(),
];

export const paginationSalesSchema = [...paginationRules(), ...period(body), ...filters(body), month(body)];

export const paginationInactiveCustomersSchema = [
  ...paginationRules(),
  body("days")
    .optional({ values: "falsy" })
    .isInt({ min: INACTIVE_DAYS.min, max: INACTIVE_DAYS.max })
    .withMessage(`Los días deben estar entre ${INACTIVE_DAYS.min} y ${INACTIVE_DAYS.max}.`)
    .toInt(),
];

// — Fase 2 (SPEC_TABLERO, decisiones 12–23) —

const limit = query("limit")
  .optional({ values: "falsy" })
  .isInt({ min: RANKING_LIMIT.min, max: RANKING_LIMIT.max })
  .withMessage(`El límite debe estar entre ${RANKING_LIMIT.min} y ${RANKING_LIMIT.max}.`)
  .toInt();

export const getReturnsSummarySchema = [...period(query)];

export const getReturnsRankingSchema = [
  ...period(query),
  metric,
  limit,
  query("dimension").isIn(Object.values(RETURN_DIMENSIONS)).withMessage("La dimensión no es válida."),
];

export const paginationReturnsSchema = [
  ...paginationRules(),
  ...period(body),
  optionalId(body, "prdId", "El producto"),
  optionalId(body, "cusId", "El cliente"),
  optionalId(body, "trrId", "El motivo"),
];

export const paginationExpiryLotsSchema = [...paginationRules(), body("bucket").isIn(EXPIRY_BUCKET_KEYS).withMessage("El tramo de vencimiento no es válido.")];

export const paginationIdleProductsSchema = [
  ...paginationRules(),
  body("days")
    .optional({ values: "falsy" })
    .isInt({ min: IDLE_DAYS.min, max: IDLE_DAYS.max })
    .withMessage(`Los días deben estar entre ${IDLE_DAYS.min} y ${IDLE_DAYS.max}.`)
    .toInt(),
];

export const getPurchasesRankingSchema = [...period(query), metric, limit];

export const paginationPurchasesSchema = [...paginationRules(), ...period(body), optionalId(body, "supId", "El proveedor")];
