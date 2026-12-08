import {
  assertReadyToConfirm,
  assertStateAllows,
  assertTransition,
  historyRow,
  parsePurchaseNumber,
  previewAmounts,
  purchaseNumber,
  resolveHeader,
  resolveLines,
  STATE_ALLOWS,
  STATES,
  TRANSITIONS,
} from "../../../../src/modules/purchasing/purchases/purchasesTerms.js";
import { PRODUCT_TYPES } from "../../../../src/common/constants/productTypes.constants.js";

const product = (extra = {}) => ({ prd_id: 1, prd_code: "35", prd_name: "OMEPRAZOL", pty_id: PRODUCT_TYPES.MEDICATION.id, prd_tracks_lot: true, prd_tracks_expiry: true, ...extra });
const products = (...list) => new Map(list.map((p) => [p.prd_id, p]));
const line = (extra = {}) => ({ prdId: 1, quantity: 3, unitCost: "1000.50", vatRate: "19", lotNumber: "L1", expiryDate: "2028-01-31", ...extra });

describe("purchasesTerms: estados y transiciones", () => {
  it("solo existen confirm (DRAFT → CONFIRMED) y cancel (CONFIRMED → CANCELLED)", () => {
    expect(Object.keys(TRANSITIONS)).toEqual(["confirm", "cancel"]);
    expect(assertTransition("confirm", STATES.DRAFT).to).toBe(STATES.CONFIRMED);
    expect(assertTransition("cancel", STATES.CONFIRMED).to).toBe(STATES.CANCELLED);
  });

  it("prohibidas: confirmar dos veces, anular un borrador, salir de anulada", () => {
    expect(() => assertTransition("confirm", STATES.CONFIRMED)).toThrow("La compra ya está confirmada.");
    expect(() => assertTransition("cancel", STATES.DRAFT)).toThrow("No se puede anular una compra borrador.");
    expect(() => assertTransition("confirm", STATES.CANCELLED)).toThrow("No se puede confirmar una compra anulada.");
    expect(() => assertTransition("reopen", STATES.CANCELLED)).toThrow();
    try {
      assertTransition("confirm", STATES.CONFIRMED);
    } catch (err) {
      expect(err.statusCode).toBe(409);
    }
  });

  it("solo el borrador se edita o elimina; la anulada no admite nada", () => {
    expect(() => assertStateAllows(STATES.DRAFT, "edit")).not.toThrow();
    expect(() => assertStateAllows(STATES.CONFIRMED, "edit")).toThrow("Una compra confirmada no se puede editar.");
    expect(() => assertStateAllows(STATES.CONFIRMED, "delete")).toThrow();
    expect(STATE_ALLOWS[STATES.CANCELLED]).toEqual([]);
  });

  it("el historial no registra una transición que la tabla no permite", () => {
    expect(historyRow({ purId: 4, action: "confirm", from: STATES.DRAFT, ctx: { useId: 1 } })).toMatchObject({ psh_from_state: "DRAFT", psh_to_state: "CONFIRMED", psh_create_by: 1 });
    expect(() => historyRow({ purId: 4, action: "cancel", from: STATES.DRAFT, ctx: { useId: 1 } })).toThrow();
  });

  it("número visible de la compra", () => {
    expect(purchaseNumber(123)).toBe("C-000123");
    expect(parsePurchaseNumber("c-000123")).toBe(123);
    expect(parsePurchaseNumber("123")).toBe(123);
    expect(parsePurchaseNumber("FV-1")).toBeNull();
  });
});

describe("purchasesTerms: encabezado, líneas y totales", () => {
  it("la fecha de la factura no puede ser futura", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(() => resolveHeader({ supId: 1, invoiceNumber: "FV-001", invoiceDate: "2026-12-02" }, now)).toThrow("La fecha de la factura no puede ser futura.");
    expect(resolveHeader({ supId: 1, invoiceNumber: "FAV-452135", invoiceDate: "2026-12-01" }, now)).toMatchObject({ pur_invoice_number: "FAV-452135" });
  });

  it("calcula por línea y suma lo redondeado (INV-I5)", () => {
    const { lines, totals } = resolveLines([line(), line({ quantity: 1, unitCost: "0.05", vatRate: "19", lotNumber: "L2" })], products(product()));
    expect(lines[0].data).toMatchObject({ pul_order: 1 });
    expect(lines[0].data.pul_subtotal.toFixed(2)).toBe("3001.50");
    expect(lines[0].data.pul_vat.toFixed(2)).toBe("570.29");
    expect(lines[1].data.pul_vat.toFixed(2)).toBe("0.01");
    expect(totals.pur_subtotal.toFixed(2)).toBe("3001.55");
    expect(totals.pur_vat.toFixed(2)).toBe("570.30");
    expect(totals.pur_total.toFixed(2)).toBe("3571.85");
  });

  it("la vista previa usa el mismo redondeo y devuelve texto", () => {
    expect(previewAmounts([{ quantity: 3, unitCost: "1000.50", vatRate: "19" }, { quantity: 1, unitCost: "0.05", vatRate: "19" }])).toEqual({
      lines: [
        { subtotal: "3001.50", vat: "570.29", total: "3571.79" },
        { subtotal: "0.05", vat: "0.01", total: "0.06" },
      ],
      subtotal: "3001.55",
      vat: "570.30",
      total: "3571.85",
    });
  });

  it("un producto sin lote ni vencimiento los guarda nulos aunque lleguen", () => {
    const { lines } = resolveLines([line()], products(product({ prd_tracks_lot: false, prd_tracks_expiry: false })));
    expect(lines[0].data).toMatchObject({ pul_lot_number: null, pul_expiry_date: null });
  });

  it("marca, laboratorio y registro: sin enviar, los del producto; enviados vacíos, vacíos; sin lote, nulos", () => {
    const withIdentity = product({ bra_id: 2, lab_id: 3, prd_sanitary_registration: "INVIMA 2024DM-0028356" });
    const proposed = resolveLines([line()], products(withIdentity)).lines[0].data;
    expect(proposed).toMatchObject({ bra_id: 2, lab_id: 3, pul_sanitary_registration: "INVIMA 2024DM-0028356" });
    const sent = resolveLines([line({ braId: 5, labId: null, sanitaryRegistration: "" })], products(withIdentity)).lines[0].data;
    expect(sent).toMatchObject({ bra_id: 5, lab_id: null, pul_sanitary_registration: null });
    const withoutLot = resolveLines([line({ braId: 5 })], products({ ...withIdentity, prd_tracks_lot: false })).lines[0].data;
    expect(withoutLot).toMatchObject({ bra_id: null, lab_id: null, pul_sanitary_registration: null });
  });

  it("un servicio no se compra; seriales solo en equipos y no más que la cantidad", () => {
    expect(() => resolveLines([line()], products(product({ pty_id: PRODUCT_TYPES.SERVICE.id, prd_name: "DOMICILIO" })))).toThrow("DOMICILIO es un servicio");
    expect(() => resolveLines([line({ serials: ["S1"] })], products(product()))).toThrow("35 no maneja seriales.");
    const equipment = product({ pty_id: PRODUCT_TYPES.EQUIPMENT.id, prd_tracks_lot: false, prd_tracks_expiry: false });
    expect(() => resolveLines([line({ quantity: 1, serials: ["S1", "S2"] })], products(equipment))).toThrow("más seriales que unidades");
    expect(() => resolveLines([line({ serials: ["S1"] }), line({ serials: ["S1"] })], products(equipment))).toThrow("repetido");
  });

  it("confirmar exige líneas, y lote y vencimiento según el producto", () => {
    const map = products(product());
    expect(() => assertReadyToConfirm([], map)).toThrow("La compra no tiene productos.");
    expect(() => assertReadyToConfirm([{ prd_id: 1, pul_lot_number: null }], map)).toThrow("Indica el lote de 35.");
    expect(() => assertReadyToConfirm([{ prd_id: 1, pul_lot_number: "L1", pul_expiry_date: null }], map)).toThrow("Indica el vencimiento de 35");
  });
});
