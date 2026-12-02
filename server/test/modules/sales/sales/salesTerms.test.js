import { Prisma } from "@prisma/client";
import { PRODUCT_TYPES } from "../../../../src/common/constants/productTypes.constants.js";
import {
  assertReadyToDispatch,
  assertStateAllows,
  assertTransition,
  historyRow,
  lotLabel,
  mergeLines,
  parseSaleNumber,
  previewAmounts,
  resolveHeader,
  resolveLines,
  saleNumber,
  STATE_ALLOWS,
  STATES,
  TRANSITIONS,
} from "../../../../src/modules/sales/sales/salesTerms.js";

const D = (value) => new Prisma.Decimal(value);
const day = (text) => new Date(`${text}T00:00:00.000Z`);

const medication = { prd_id: 7, prd_code: "35", prd_name: "OMEPRAZOL", pty_id: PRODUCT_TYPES.MEDICATION.id };
const service = { prd_id: 8, prd_code: "DOM", prd_name: "DOMICILIO", pty_id: PRODUCT_TYPES.SERVICE.id };
const equipment = { prd_id: 9, prd_code: "EQ1", prd_name: "TENSIÓMETRO", pty_id: PRODUCT_TYPES.EQUIPMENT.id };
const products = new Map([medication, service, equipment].map((p) => [p.prd_id, p]));
const lots = new Map([
  [1, { lot_id: 1, prd_id: 7, lot_number: "L1", lot_expiry_date: day("2027-06-30") }],
  [2, { lot_id: 2, prd_id: 7, lot_number: "L0", lot_expiry_date: day("2026-11-30") }],
  [3, { lot_id: 3, prd_id: 9, lot_number: null, lot_expiry_date: null }],
]);

const line = (extra = {}) => ({ prdId: 7, lotId: 1, quantity: 2, unitPrice: "5000", serIds: [], ...extra });

describe("salesTerms: estados y transiciones", () => {
  it("toda transición sale de un estado que la admite", () => {
    for (const [name, rule] of Object.entries(TRANSITIONS)) {
      for (const from of rule.from) expect(STATE_ALLOWS[from]).toContain(name);
    }
    expect(STATE_ALLOWS[STATES.CANCELLED]).toEqual([]);
  });

  it("despachar dos veces o anular un borrador: 409 con el mensaje del estado", () => {
    expect(() => assertTransition("dispatch", "DISPATCHED")).toThrow("La venta ya está despachada.");
    expect(() => assertTransition("cancel", "DRAFT")).toThrow("No se puede anular una venta borrador.");
    expect(() => assertStateAllows("DISPATCHED", "edit")).toThrow("Una venta despachada no se puede editar.");
    expect(assertTransition("dispatch", "DRAFT").to).toBe("DISPATCHED");
  });

  it("el historial sale de la tabla de transiciones", () => {
    expect(historyRow({ salId: 3, action: "cancel", from: "DISPATCHED", ctx: { useId: 1 }, trrId: 7 })).toEqual({
      sal_id: 3,
      ssh_action: "cancel",
      ssh_from_state: "DISPATCHED",
      ssh_to_state: "CANCELLED",
      trr_id: 7,
      ssh_observation: null,
      ssh_create_by: 1,
    });
  });

  it("número visible y su lectura", () => {
    expect(saleNumber(12)).toBe("V-000012");
    expect(parseSaleNumber("v-12")).toBe(12);
    expect(parseSaleNumber("000012")).toBe(12);
    expect(parseSaleNumber("C-12")).toBeNull();
  });

  it("la fecha de la venta no puede ser futura", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    expect(() => resolveHeader({ cusId: 1, cadId: 2, saleDate: "2026-12-03" }, now)).toThrow("La fecha de la venta no puede ser futura.");
    expect(resolveHeader({ cusId: 1, cadId: 2, saleDate: "2026-12-02", notes: "" }, now)).toEqual({ cus_id: 1, cad_id: 2, sal_date: day("2026-12-02"), sal_notes: null });
  });
});

describe("salesTerms: líneas", () => {
  it("une las líneas del mismo producto y lote; no une servicios ni líneas sin lote", () => {
    const merged = mergeLines([line(), line({ quantity: 3, unitPrice: "9999" }), line({ prdId: 8, lotId: null }), line({ prdId: 8, lotId: null, unitPrice: "8000" }), line({ lotId: null })]);
    expect(merged.map((l) => [l.prdId, l.lotId, l.quantity, l.unitPrice])).toEqual([
      [7, 1, 5, "5000"],
      [8, null, 2, "5000"],
      [8, null, 2, "8000"],
      [7, null, 2, "5000"],
    ]);
  });

  it("calcula importes sin IVA (decisión 5) y totales como suma de líneas (INV-V2)", () => {
    const { lines, totals } = resolveLines([line({ quantity: 3, unitPrice: "1333.33" }), line({ prdId: 8, lotId: null, quantity: 1, unitPrice: "8000" })], products, lots);
    expect(lines[0].data).toMatchObject({ sll_order: 1, prd_id: 7, lot_id: 1, sll_quantity: 3 });
    expect(lines[0].data.sll_vat_rate.toFixed(2)).toBe("0.00");
    expect(lines[0].data.sll_total.toFixed(2)).toBe("3999.99");
    expect(lines[1].data).toMatchObject({ prd_id: 8, lot_id: null });
    expect(totals.sal_total.toFixed(2)).toBe("11999.99");
    expect(totals.sal_vat.toFixed(2)).toBe("0.00");
  });

  it("un servicio nunca guarda lote; el borrador admite un producto sin lote todavía", () => {
    const { lines } = resolveLines([line({ prdId: 8, lotId: 1 }), line({ lotId: null })], products, lots);
    expect(lines.map((l) => l.data.lot_id)).toEqual([null, null]);
  });

  it("un lote de otro producto: 400", () => {
    expect(() => resolveLines([line({ lotId: 3 })], products, lots)).toThrow("El lote elegido no es de 35.");
  });

  it("seriales: solo en equipos, con lote y no más que la cantidad", () => {
    expect(() => resolveLines([line({ serIds: [4] })], products, lots)).toThrow("35 no maneja seriales.");
    expect(() => resolveLines([line({ prdId: 9, lotId: null, serIds: [4] })], products, lots)).toThrow("Elige el lote de EQ1 antes de sus seriales.");
    expect(() => resolveLines([line({ prdId: 9, lotId: 3, quantity: 1, serIds: [4, 5] })], products, lots)).toThrow("EQ1 tiene más seriales que unidades.");
    expect(resolveLines([line({ prdId: 9, lotId: 3, quantity: 2, serIds: [4, 5] })], products, lots).lines[0].serIds).toEqual([4, 5]);
  });

  it("la vista previa usa el mismo redondeo", () => {
    expect(previewAmounts([{ quantity: 3, unitPrice: "1333.33" }])).toEqual({
      lines: [{ subtotal: "3999.99", vat: "0.00", total: "3999.99" }],
      subtotal: "3999.99",
      vat: "0.00",
      total: "3999.99",
    });
  });
});

describe("salesTerms: guardas del despacho", () => {
  const stored = (extra = {}) => ({ sll_order: 1, prd_id: 7, lot_id: 1, sll_quantity: 2, sll_unit_price: D("5000"), ...extra });

  it("sin líneas: 400", () => {
    expect(() => assertReadyToDispatch([], products, lots, day("2026-12-02"))).toThrow("La venta no tiene productos.");
  });

  it("un producto con inventario sin lote: 400", () => {
    expect(() => assertReadyToDispatch([stored({ lot_id: null })], products, lots, day("2026-12-02"))).toThrow("Indica el lote de 35.");
  });

  it("un lote vencido a la fecha de la venta no se despacha (INV-V5); el mismo día de vencimiento sí", () => {
    expect(() => assertReadyToDispatch([stored({ lot_id: 2 })], products, lots, day("2026-12-02"))).toThrow(
      "El lote L0 de 35 venció el 2026-11-30: no se puede despachar."
    );
    expect(() => assertReadyToDispatch([stored({ lot_id: 2 })], products, lots, day("2026-11-30"))).not.toThrow();
  });

  it("un servicio pasa sin lote; un producto sin vencimiento pasa", () => {
    expect(() => assertReadyToDispatch([stored({ prd_id: 8, lot_id: null }), stored({ prd_id: 9, lot_id: 3 })], products, lots, day("2026-12-02"))).not.toThrow();
  });

  it("etiqueta del lote para los mensajes", () => {
    expect(lotLabel(lots.get(1), medication)).toBe("del lote L1 de 35");
    expect(lotLabel(lots.get(3), equipment)).toBe("del producto EQ1");
  });
});
