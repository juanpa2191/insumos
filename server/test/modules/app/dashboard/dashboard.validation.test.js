import { validationResult } from "express-validator";
import {
  getRankingSchema,
  getReturnsRankingSchema,
  getSummarySchema,
  paginationExpiryLotsSchema,
  paginationIdleProductsSchema,
  paginationInactiveCustomersSchema,
  paginationSalesSchema,
} from "../../../../src/modules/app/dashboard/dashboard.validation.js";

const run = async (schema, { query = {}, body = {} }) => {
  const req = { query, body };
  for (const rule of schema) await rule.run(req);
  return { req, errors: validationResult(req).array().map((e) => e.msg) };
};

describe("validación del tablero (SPEC_TABLERO, API)", () => {
  it("el periodo es obligatorio y con fechas reales", async () => {
    expect((await run(getSummarySchema, { query: { from: "2026-01-01", to: "2026-12-07" } })).errors).toEqual([]);
    expect((await run(getSummarySchema, { query: {} })).errors).toEqual(expect.arrayContaining(["La fecha desde es requerida.", "La fecha hasta es requerida."]));
    expect((await run(getSummarySchema, { query: { from: "2026-02-30", to: "2026-12-07" } })).errors).toContain("La fecha desde es requerida.");
  });

  it("ranking: compare es true o false", async () => {
    const base = { from: "2026-01-01", to: "2026-12-07", dimension: "customer" };
    const yes = await run(getRankingSchema, { query: { ...base, compare: "true" } });
    expect(yes.errors).toEqual([]);
    expect(yes.req.query.compare).toBe(true);
    expect((await run(getRankingSchema, { query: { ...base, compare: "false" } })).req.query.compare).toBe(false);
    expect((await run(getRankingSchema, { query: { ...base, compare: "si" } })).errors).toContain("La comparación debe ser true o false.");
  });

  it("ranking: dimensión y métrica de la lista, límite entre 5 y 20, mes AAAA-MM", async () => {
    const ok = await run(getRankingSchema, { query: { from: "2026-01-01", to: "2026-12-07", dimension: "product", metric: "units", limit: "10", prdId: "3", month: "2026-11" } });
    expect(ok.errors).toEqual([]);
    expect(ok.req.query).toMatchObject({ limit: 10, prdId: 3 });
    const bad = await run(getRankingSchema, { query: { from: "2026-01-01", to: "2026-12-07", dimension: "users", metric: "cost", limit: "50", month: "2026-13" } });
    expect(bad.errors).toEqual(
      expect.arrayContaining([
        "La dimensión no es válida.",
        "La métrica debe ser valor o unidades.",
        "El límite debe estar entre 5 y 20.",
        "El mes no es válido.",
      ])
    );
  });

  it("listados: ids enteros y días entre 30 y 365", async () => {
    expect((await run(paginationSalesSchema, { body: { from: "2026-01-01", to: "2026-12-07", cusId: "x" } })).errors).toContain("El cliente no es válido.");
    expect((await run(paginationInactiveCustomersSchema, { body: { days: 10 } })).errors).toContain("Los días deben estar entre 30 y 365.");
    expect((await run(paginationInactiveCustomersSchema, { body: { days: 60, first: 0, rows: 10 } })).errors).toEqual([]);
  });

  it("fase 2: grupos, devoluciones, tramos y días sin movimiento", async () => {
    const group = await run(getRankingSchema, { query: { from: "2026-01-01", to: "2026-12-07", dimension: "municipality", braId: "4", munId: "x" } });
    expect(group.errors).toEqual(["El municipio no es válido."]);
    expect(group.req.query.braId).toBe(4);
    expect((await run(getReturnsRankingSchema, { query: { from: "2026-01-01", to: "2026-12-07", dimension: "brand" } })).errors).toEqual(["La dimensión no es válida."]);
    expect((await run(paginationExpiryLotsSchema, { body: { bucket: "D30" } })).errors).toEqual([]);
    expect((await run(paginationExpiryLotsSchema, { body: { bucket: "D45" } })).errors).toEqual(["El tramo de vencimiento no es válido."]);
    expect((await run(paginationIdleProductsSchema, { body: { days: "10" } })).errors).toEqual(["Los días deben estar entre 30 y 365."]);
  });
});
