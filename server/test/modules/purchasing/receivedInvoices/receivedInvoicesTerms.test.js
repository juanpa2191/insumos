import {
  assertTransition,
  historyRow,
  isCompanyNit,
  mainResult,
  searchSince,
  STATE_ALLOWS,
  STATES,
  TRANSITIONS,
} from "../../../../src/modules/purchasing/receivedInvoices/receivedInvoicesTerms.js";

describe("facturas recibidas: estados y transiciones", () => {
  it.each([
    ["register", "PENDING", "REGISTERED"],
    ["discard", "PENDING", "DISCARDED"],
    ["reopen", "REGISTERED", "PENDING"],
    ["reopen", "DISCARDED", "PENDING"],
  ])("%s: %s → %s", (action, from, to) => {
    expect(assertTransition(action, from).to).toBe(to);
    expect(STATE_ALLOWS[from]).toContain(action);
  });

  it.each([
    ["register", "REGISTERED", "La factura ya está registrada."],
    ["register", "DISCARDED", "La factura ya está descartada."],
    ["discard", "REGISTERED", "La factura ya está registrada."],
    ["discard", "DISCARDED", "La factura ya está descartada."],
    ["reopen", "PENDING", "La factura ya está por verificar."],
  ])("%s desde %s: 409", (action, from, message) => {
    expect(() => assertTransition(action, from)).toThrow(expect.objectContaining({ statusCode: 409, message }));
    expect(STATE_ALLOWS[from]).not.toContain(action);
  });

  it("cada transición tiene permiso, y el historial sale de la tabla", () => {
    for (const rule of Object.values(TRANSITIONS)) expect(Number.isInteger(rule.permission)).toBe(true);
    expect(historyRow({ rinId: 3, action: "discard", from: STATES.PENDING, ctx: { useId: 1 }, trrId: 24 })).toEqual({
      rin_id: 3,
      rsh_action: "discard",
      rsh_from_state: "PENDING",
      rsh_to_state: "DISCARDED",
      trr_id: 24,
      rsh_observation: null,
      rsh_create_by: 1,
    });
  });
});

describe("de quién es la factura", () => {
  it.each([
    ["85.469.217-4", "85469217", true],
    ["85.469.217-4", "854692174", true],
    ["85469217", "854692174", true],
    ["85.469.217-4", "854692175", false],
    ["85.469.217-4", "8546921", false],
    ["85.469.217-4", "222222222222", false],
    ["85.469.217-4", null, false],
    ["", "85469217", false],
  ])("empresa %s, comprador %s → %s", (company, buyer, expected) => {
    expect(isCompanyNit(company, buyer)).toBe(expected);
  });
});

it("el correo toma el resultado más útil de sus adjuntos", () => {
  expect(mainResult(["NOT_INVOICE", "DUPLICATED", "RECEIVED"])).toBe("RECEIVED");
  expect(mainResult(["NOT_INVOICE", "UNREADABLE", "OTHER_BUYER"])).toBe("OTHER_BUYER");
  expect(mainResult([])).toBe("NOT_INVOICE");
});

it("el buzón se busca desde el día anterior al corte", () => {
  expect(searchSince("2027-01-01").toISOString()).toBe("2026-12-31T00:00:00.000Z");
});
