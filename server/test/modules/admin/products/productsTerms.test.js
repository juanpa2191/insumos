import { MESSAGES, ingredientsText, resolveProduct } from "../../../../src/modules/admin/products/productsTerms.js";
import { PRODUCT_TYPES } from "../../../../src/common/constants/productTypes.constants.js";

const supply = (extra = {}) => ({
  code: "2-A",
  name: "AGUJA HIPODÉRMICA 18G X 1½",
  ptyId: PRODUCT_TYPES.MEDICAL_SUPPLY.id,
  catId: 1,
  usage: "HUMAN",
  saleUnitPrsId: 1,
  salePrice: "14500",
  tracksLot: true,
  tracksExpiry: true,
  ...extra,
});

const medication = (extra = {}) =>
  supply({
    ptyId: PRODUCT_TYPES.MEDICATION.id,
    phfId: 2,
    ingredients: [{ name: "FENOTEROL", concentration: "0.50 MCG/ML" }, { name: "IPRATROPIO", concentration: "" }],
    routeIds: [3, 1, 3],
    ...extra,
  });

const reason = (fn) => {
  try {
    fn();
  } catch (err) {
    return { status: err.statusCode, message: err.message };
  }
  return null;
};

describe("productsTerms.resolveProduct", () => {
  it("un insumo válido se normaliza con el precio exacto", () => {
    const { data, ingredients, routeIds } = resolveProduct(supply());
    expect(data).toMatchObject({ prd_code: "2-A", pty_id: 1, prd_tracks_lot: true, prd_tracks_expiry: true, prd_has_vat: false, prd_vat_rate: null, phf_id: null });
    expect(data.prd_sale_price.toFixed(2)).toBe("14500.00");
    expect(ingredients).toEqual([]);
    expect(routeIds).toEqual([]);
  });

  it("un medicamento lleva forma, principios activos y vías sin repetir", () => {
    const { data, ingredients, routeIds } = resolveProduct(medication());
    expect(data.phf_id).toBe(2);
    expect(ingredients).toEqual([
      { name: "FENOTEROL", concentration: "0.50 MCG/ML" },
      { name: "IPRATROPIO", concentration: null },
    ]);
    expect(routeIds).toEqual([1, 3]);
  });

  it.each([
    [{ phfId: null }, MESSAGES.medicationRequiresForm],
    [{ ingredients: [] }, MESSAGES.medicationRequiresIngredients],
    [{ routeIds: [] }, MESSAGES.medicationRequiresRoutes],
  ])("a un medicamento le falta un dato: 400 (%o)", (extra, message) => {
    expect(reason(() => resolveProduct(medication(extra)))).toEqual({ status: 400, message });
  });

  it("un insumo con datos de medicamento: 400", () => {
    expect(reason(() => resolveProduct(supply({ routeIds: [1] })))).toEqual({ status: 400, message: MESSAGES.onlyMedication });
  });

  it("un servicio no maneja lote, vencimiento, estéril ni cadena de frío aunque se marquen", () => {
    const { data } = resolveProduct(supply({ ptyId: PRODUCT_TYPES.SERVICE.id, isSterile: true, coldChain: true }));
    expect(data).toMatchObject({ prd_tracks_lot: false, prd_tracks_expiry: false, prd_is_sterile: false, prd_cold_chain: false });
  });

  it("existencia mínima: se guarda en un producto físico; vacía o en un servicio, nula", () => {
    expect(resolveProduct(supply({ minStock: 0 })).data.prd_min_stock).toBe(0);
    expect(resolveProduct(supply({ minStock: 12 })).data.prd_min_stock).toBe(12);
    expect(resolveProduct(supply({ minStock: null })).data.prd_min_stock).toBeNull();
    expect(resolveProduct(supply({ ptyId: PRODUCT_TYPES.SERVICE.id, minStock: 5 })).data.prd_min_stock).toBeNull();
  });

  it("vencimiento sin lote: 400", () => {
    expect(reason(() => resolveProduct(supply({ tracksLot: false })))).toEqual({ status: 400, message: MESSAGES.expiryNeedsLot });
  });

  it("instrumental: lote sin vencimiento es válido", () => {
    const { data } = resolveProduct(supply({ ptyId: PRODUCT_TYPES.INSTRUMENT.id, tracksExpiry: false }));
    expect(data).toMatchObject({ prd_tracks_lot: true, prd_tracks_expiry: false });
  });

  it("con IVA exige una tarifa en (0, 100], que puede no ser 19", () => {
    expect(reason(() => resolveProduct(supply({ hasVat: true })))).toEqual({ status: 400, message: MESSAGES.vatRateRequired });
    expect(reason(() => resolveProduct(supply({ hasVat: true, vatRate: "0" })))).toEqual({ status: 400, message: MESSAGES.vatRateRequired });
    expect(resolveProduct(supply({ hasVat: true, vatRate: "5" })).data.prd_vat_rate.toFixed(2)).toBe("5.00");
  });

  it("sin IVA descarta la tarifa que llegue", () => {
    expect(resolveProduct(supply({ hasVat: false, vatRate: "19" })).data.prd_vat_rate).toBeNull();
  });

  it("el contenido va completo o no va", () => {
    expect(reason(() => resolveProduct(supply({ contentQuantity: 100 })))).toEqual({ status: 400, message: MESSAGES.contentIncomplete });
    expect(resolveProduct(supply({ contentQuantity: 100, contentPrsId: 4 })).data).toMatchObject({ prd_content_quantity: 100, prd_content_prs_id: 4 });
  });

  it("tipo inexistente: 400", () => {
    expect(reason(() => resolveProduct(supply({ ptyId: 99 })))).toEqual({ status: 400, message: MESSAGES.unknownType });
  });

  it("los principios activos se resumen en un texto", () => {
    expect(ingredientsText([{ name: "A", concentration: "1 MG" }, { name: "B", concentration: null }])).toBe("A 1 MG; B");
  });
});
