// Reglas puras del precio de venta y el porcentaje de ganancia (docs/specs/SPEC_PRECIO_GANANCIA.md), sin
// Prisma: las usan el endpoint de vista previa y las reglas de las líneas de compras y ventas. La
// escritura en el producto, con bitácora, es applySalePrices en products.service.js.
import { markupFromPrice, moneyText, percentText, priceFromMarkup, toMoney, toPercent } from "../../../common/utils/money.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";

/** ¿Trae un valor? (nulo, ausente o vacío = no). */
export const hasValue = (value) => value !== undefined && value !== null && value !== "";

export const PRICE_MESSAGES = Object.freeze({
  forbidden: "No tienes permiso para cambiar el precio de venta.",
  noCost: "Sin costo no se puede calcular el precio desde el porcentaje.",
  percentRange: (code) => `El porcentaje de ganancia de ${code} debe estar entre −99,99 y 999,99.`,
  percentWithoutPrice: (code) => `El porcentaje de ganancia de ${code} necesita el precio de venta.`,
  twoPrices: (code) => `${code} tiene dos precios de venta distintos.`,
});

/**
 * Vista previa (DEC-024: el servidor calcula). Con el porcentaje, el precio redondeado a peso; con el
 * precio, el porcentaje a 2 decimales (nulo sin costo o fuera de rango). Devuelve texto.
 */
export const calculateSalePrice = ({ cost, percent, price }) => {
  const hasCost = hasValue(cost);
  if (hasValue(percent)) {
    if (!hasCost || toMoney(cost).lessThanOrEqualTo(0)) throw httpError(400, PRICE_MESSAGES.noCost);
    const value = toPercent(percent);
    return { price: moneyText(priceFromMarkup(cost, value)), percent: percentText(value) };
  }
  const markup = hasCost ? markupFromPrice(cost, price) : null;
  return { price: moneyText(price), percent: markup === null ? null : percentText(markup) };
};

/**
 * Un producto tiene un solo precio: dos entradas del mismo producto con precios distintos → 400.
 * @param {{ prdId: number, code: string, price: import("@prisma/client").Prisma.Decimal }[]} entries
 */
export const assertSinglePricePerProduct = (entries) => {
  const seen = new Map();
  for (const entry of entries) {
    const previous = seen.get(entry.prdId);
    if (previous && !previous.equals(entry.price)) throw httpError(400, PRICE_MESSAGES.twoPrices(entry.code));
    seen.set(entry.prdId, entry.price);
  }
};
