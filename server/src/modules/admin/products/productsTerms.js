// Reglas puras del producto según su tipo (docs/specs/SPEC_CATALOGO_PRODUCTOS.md, "Reglas"). Sin
// Prisma ni BD: reciben los valores ya validados en forma por products.validation.js y devuelven los
// datos normalizados, o lanzan un 400 con el motivo. Las prueba productsTerms.test.js sin mocks.
import { productTypeById } from "../../../common/constants/productTypes.constants.js";
import { isPercentInRange, isProfitPercentInRange, toMoney, toPercent } from "../../../common/utils/money.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";
import { hasValue } from "./productPricing.js";
import { isValidGtin, parseBarcode } from "../../../common/utils/barcode.utils.js";

export const MAX_BARCODES = 20;

const badRequest = (message) => httpError(400, message);

export const PRODUCT_USAGES = Object.freeze({ HUMAN: "HUMAN", VETERINARY: "VETERINARY" });
export const USAGE_NAMES = Object.freeze({ HUMAN: "Humano", VETERINARY: "Veterinario" });

export const MESSAGES = Object.freeze({
  unknownType: "El tipo de producto no existe.",
  typeChanged: "El tipo de un producto no se puede cambiar después de crearlo.",
  medicationRequiresForm: "Un medicamento necesita su forma farmacéutica.",
  medicationRequiresIngredients: "Un medicamento necesita al menos un principio activo.",
  medicationRequiresRoutes: "Un medicamento necesita al menos una vía de administración.",
  onlyMedication: "Solo los medicamentos tienen forma farmacéutica, principios activos y vías de administración.",
  expiryNeedsLot: "Un producto que maneja vencimiento también debe manejar lote.",
  vatRateRequired: "Indica la tarifa de IVA: mayor que 0 y hasta 100.",
  profitPercentRange: "El porcentaje de ganancia debe estar entre −99,99 y 999,99.",
  contentIncomplete: "Indica la cantidad y la presentación del contenido, o ninguna de las dos.",
  barcodeTooShort: "El código de barras debe tener al menos 4 caracteres.",
  tooManyBarcodes: `Un producto admite hasta ${MAX_BARCODES} códigos de barras.`,
});

/** "El código de barras X no es válido…" */
export const invalidBarcodeMessage = (code) => `El código de barras ${code} no es válido: revisa el dígito de control.`;

/**
 * Normaliza un código de barras para guardarlo (INV-I7): GTIN a 14 dígitos con su dígito de control
 * verificado; cualquier otro, en mayúsculas. De un GS1 se toma solo el GTIN (el lote es de la compra).
 */
export const resolveBarcode = (raw) => {
  const read = parseBarcode(raw);
  if (read.code.length < 4) throw badRequest(MESSAGES.barcodeTooShort);
  if (read.isGtin && !isValidGtin(read.code)) throw badRequest(invalidBarcodeMessage(String(raw).trim()));
  return read.code;
};

/** Lista de códigos normalizados, sin repetidos, en el orden recibido. */
export const resolveBarcodes = (list) => {
  const codes = [...new Set((list ?? []).filter((raw) => String(raw ?? "").trim()).map(resolveBarcode))];
  if (codes.length > MAX_BARCODES) throw badRequest(MESSAGES.tooManyBarcodes);
  return codes;
};


/** Forma farmacéutica, principios activos y vías: obligatorios en un medicamento, prohibidos en los demás. */
const resolveMedication = (type, input) => {
  const ingredients = (input.ingredients ?? []).map((item) => ({ name: item.name, concentration: item.concentration || null }));
  const routeIds = [...new Set((input.routeIds ?? []).map(Number))].sort((a, b) => a - b);
  const phfId = input.phfId ?? null;
  if (!type.isMedication) {
    if (phfId || ingredients.length || routeIds.length) throw badRequest(MESSAGES.onlyMedication);
    return { ingredients, routeIds, phfId: null };
  }
  if (!phfId) throw badRequest(MESSAGES.medicationRequiresForm);
  if (ingredients.length === 0) throw badRequest(MESSAGES.medicationRequiresIngredients);
  if (routeIds.length === 0) throw badRequest(MESSAGES.medicationRequiresRoutes);
  return { ingredients, routeIds, phfId };
};

/** Un servicio (domicilio) no maneja inventario: sin lote, vencimiento, estéril ni cadena de frío. */
const resolveTracking = (type, input) => {
  const physical = type.tracksStock;
  const tracksLot = physical && Boolean(input.tracksLot);
  const tracksExpiry = physical && Boolean(input.tracksExpiry);
  if (tracksExpiry && !tracksLot) throw badRequest(MESSAGES.expiryNeedsLot);
  return { tracksLot, tracksExpiry, physical };
};

/** Cantidad y presentación del contenido van juntas o no van. */
const resolveContent = (input) => {
  const contentQuantity = input.contentQuantity ?? null;
  const contentPrsId = input.contentPrsId ?? null;
  if ((contentQuantity === null) !== (contentPrsId === null)) throw badRequest(MESSAGES.contentIncomplete);
  return { contentQuantity, contentPrsId };
};

/**
 * Normaliza un producto según su tipo.
 * @param {object} input  Valores del body (camelCase), ya validados en forma.
 * @returns {{ data: object, ingredients: {name, concentration}[], routeIds: number[], type: object }}
 */
export const resolveProduct = (input) => {
  const type = productTypeById(input.ptyId);
  if (!type) throw badRequest(MESSAGES.unknownType);

  const { ingredients, routeIds, phfId } = resolveMedication(type, input);
  const { tracksLot, tracksExpiry, physical } = resolveTracking(type, input);
  const hasVat = Boolean(input.hasVat);
  if (hasVat && (!input.vatRate || !isPercentInRange(input.vatRate))) throw badRequest(MESSAGES.vatRateRequired);
  const profitPercent = hasValue(input.profitPercent) ? toPercent(input.profitPercent) : null;
  if (profitPercent !== null && !isProfitPercentInRange(profitPercent)) throw badRequest(MESSAGES.profitPercentRange);
  const { contentQuantity, contentPrsId } = resolveContent(input);

  return {
    type,
    ingredients,
    routeIds,
    barcodes: resolveBarcodes(input.barcodes),
    data: {
      prd_code: input.code,
      prd_name: input.name,
      prd_description: input.description || null,
      pty_id: type.id,
      cat_id: input.catId,
      bra_id: input.braId ?? null,
      lab_id: input.labId ?? null,
      prd_reference: input.reference || null,
      prd_sanitary_registration: input.sanitaryRegistration || null,
      prd_usage: input.usage,
      prd_sale_unit_prs_id: input.saleUnitPrsId,
      prd_content_quantity: contentQuantity,
      prd_content_prs_id: contentPrsId,
      prd_sale_price: toMoney(input.salePrice),
      prd_profit_percent: profitPercent,
      prd_has_vat: hasVat,
      prd_vat_rate: hasVat ? toPercent(input.vatRate) : null,
      prd_tracks_lot: tracksLot,
      prd_tracks_expiry: tracksExpiry,
      prd_is_sterile: physical && Boolean(input.isSterile),
      prd_cold_chain: physical && Boolean(input.coldChain),
      // Existencia mínima: nula = sin aviso de existencia baja; un servicio no tiene existencia (SPEC_NOTIFICACIONES, etapa E).
      prd_min_stock: physical && Number.isInteger(input.minStock) ? input.minStock : null,
      phf_id: phfId,
    },
  };
};

/** Texto de los principios activos para la bitácora y el reporte ("FENOTEROL 0.5 MCG; IPRATROPIO"). */
export const ingredientsText = (ingredients) =>
  ingredients.map((i) => (i.concentration ? `${i.name} ${i.concentration}` : i.name)).join("; ");
