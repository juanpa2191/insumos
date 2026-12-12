// Aritmética y formato de importes y porcentajes (DEC-024). Único archivo del servidor que redondea:
// medio hacia arriba, solo cuando sobran decimales. Un importe se recibe como cadena y así se trata
// hasta entrar en Prisma.Decimal; nunca pasa por Number, parseFloat ni toNumber.
import { Prisma } from "@prisma/client";

const { Decimal } = Prisma;

export const MONEY_SCALE = 2;
export const PERCENT_SCALE = 2;

/** Cadena con formato de importe positivo o cero: dígitos y hasta 2 decimales con punto. */
export const MONEY_PATTERN = /^\d{1,16}(\.\d{1,2})?$/;
/** Porcentaje: hasta 3 enteros y 2 decimales (DECIMAL(5,2)). */
export const PERCENT_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;

const toDecimal = (value) => (value instanceof Decimal ? value : new Decimal(String(value).trim()));

/** Importe exacto, redondeado a 2 decimales. */
export const toMoney = (value) => toDecimal(value).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);

/** Importe redondeado a pesos enteros (medio hacia arriba), con 2 decimales en cero. */
export const toPesos = (value) => toDecimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toDecimalPlaces(MONEY_SCALE);

/**
 * Costo de un renglón de la factura en unidades del producto (DESGLOSE_LECTURA_FOTO, "Unidades"):
 * "invoiceUnits de la factura = productUnits del producto" → costo × invoiceUnits / productUnits, a centavos.
 * Ejemplo: 300 agujas a 71,87 con 100 = 1 → 7.187 por caja.
 */
export const convertUnitCost = (unitCost, invoiceUnits, productUnits) =>
  toMoney(toDecimal(unitCost).times(String(invoiceUnits)).dividedBy(String(productUnits)));

/** Porcentaje pactado, redondeado a 2 decimales. */
export const toPercent = (value) => toDecimal(value).toDecimalPlaces(PERCENT_SCALE, Decimal.ROUND_HALF_UP);

/** Texto con 2 decimales para la API ("14500.00"); null si no hay valor. */
export const moneyText = (value) => (value === null || value === undefined ? null : toMoney(value).toFixed(MONEY_SCALE));

/** Texto con 2 decimales para la API ("19.00"); null si no hay valor. */
export const percentText = (value) => (value === null || value === undefined ? null : toPercent(value).toFixed(PERCENT_SCALE));

/** ¿El porcentaje está en (0, 100]? */
export const isPercentInRange = (value) => {
  const percent = toPercent(value);
  return percent.greaterThan(0) && percent.lessThanOrEqualTo(100);
};

const HUNDRED = new Decimal(100);

/**
 * Importes de una línea de documento (DEC-024): subtotal = cantidad × costo unitario, IVA = subtotal ×
 * tarifa / 100, cada uno redondeado una vez; total = subtotal + IVA. La cantidad es un entero.
 * @returns {{ subtotal: Decimal, vat: Decimal, total: Decimal }}
 */
export const lineAmounts = (quantity, unitCost, vatRate) => {
  const subtotal = toMoney(toDecimal(unitCost).times(new Decimal(String(quantity))));
  const vat = toMoney(subtotal.times(toDecimal(vatRate ?? 0)).dividedBy(HUNDRED));
  return { subtotal, vat, total: subtotal.plus(vat) };
};

/** ¿El descuento está en [0, 100)? (0 = sin descuento; 100 regalaría la mercancía). */
export const isDiscountPercentInRange = (value) => {
  const percent = toPercent(value);
  return percent.greaterThanOrEqualTo(0) && percent.lessThan(HUNDRED);
};

/**
 * Importes de una línea con descuento del producto (DESGLOSE_DESCUENTO_FECHA_PAGO): bruto = cantidad ×
 * costo (exacto); descuento = bruto × % / 100 redondeado una vez; subtotal = bruto − descuento; IVA =
 * subtotal × tarifa / 100 redondeado una vez. El descuento baja la base del IVA.
 * @returns {{ gross: Decimal, discount: Decimal, subtotal: Decimal, vat: Decimal }}
 */
export const discountedLineAmounts = (quantity, unitCost, discountPercent, vatRate) => {
  const gross = toMoney(toDecimal(unitCost).times(new Decimal(String(quantity))));
  const discount = toMoney(gross.times(toDecimal(discountPercent ?? 0)).dividedBy(HUNDRED));
  const subtotal = gross.minus(discount);
  const vat = toMoney(subtotal.times(toDecimal(vatRate ?? 0)).dividedBy(HUNDRED));
  return { gross, discount, subtotal, vat };
};

/**
 * Costo unitario promedio ponderado: Σ(cantidad × costo) / Σ cantidad, redondeado una vez. Las
 * cantidades llevan signo (una anulación resta). Null si no queda cantidad o ninguna entrada tiene costo.
 * @param {{ quantity: number, unitCost: Decimal|string|null }[]} entries
 */
export const weightedUnitCost = (entries) => {
  let units = 0;
  let amount = new Decimal(0);
  for (const entry of entries) {
    if (entry.unitCost === null || entry.unitCost === undefined) continue;
    units += entry.quantity;
    amount = amount.plus(toDecimal(entry.unitCost).times(new Decimal(String(entry.quantity))));
  }
  return units > 0 ? toMoney(amount.dividedBy(new Decimal(String(units)))) : null;
};

/** Suma exacta de importes (ya redondeados). */
export const sumMoney = (values) => values.reduce((acc, value) => acc.plus(toDecimal(value)), new Decimal(0));

/** ¿El porcentaje está en [0, 100]? (una tarifa de IVA puede ser 0). */
export const isRateInRange = (value) => {
  const percent = toPercent(value);
  return percent.greaterThanOrEqualTo(0) && percent.lessThanOrEqualTo(100);
};

// — Precio de venta y porcentaje de ganancia (docs/specs/SPEC_PRECIO_GANANCIA.md) —

/** Porcentaje de ganancia: con signo, hasta 3 enteros y 2 decimales (DECIMAL(5,2)). */
export const PROFIT_PERCENT_PATTERN = /^-?\d{1,3}(\.\d{1,2})?$/;
const PROFIT_PERCENT_MIN = new Decimal("-99.99");
const PROFIT_PERCENT_MAX = new Decimal("999.99");

/** ¿El porcentaje de ganancia está en [−99,99, 999,99]? */
export const isProfitPercentInRange = (value) => {
  const percent = toPercent(value);
  return percent.greaterThanOrEqualTo(PROFIT_PERCENT_MIN) && percent.lessThanOrEqualTo(PROFIT_PERCENT_MAX);
};

/**
 * Precio de venta desde el costo y el porcentaje de ganancia sobre el costo: costo × (1 + % / 100),
 * redondeado a peso entero (medio hacia arriba). Se guarda con 2 decimales ("60000.00").
 */
export const priceFromMarkup = (cost, percent) =>
  toDecimal(cost).times(HUNDRED.plus(toDecimal(percent))).dividedBy(HUNDRED).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toDecimalPlaces(MONEY_SCALE);

/**
 * Porcentaje de ganancia de un precio sobre el costo: (precio / costo − 1) × 100, a 2 decimales.
 * Null si no hay costo (o es 0) o si el resultado sale del rango de la columna.
 */
export const markupFromPrice = (cost, price) => {
  if (cost === null || cost === undefined || cost === "") return null;
  const base = toDecimal(cost);
  if (base.lessThanOrEqualTo(0)) return null;
  const percent = toPercent(toDecimal(price).dividedBy(base).minus(1).times(HUNDRED));
  return isProfitPercentInRange(percent) ? percent : null;
};

/**
 * Variación de un importe frente al anterior, en %: (actual / anterior − 1) × 100, a 2 decimales
 * (SPEC_HISTORIAL_PRECIOS). Null si no hay anterior o es 0. Sin tope: solo se muestra.
 */
export const variationPercent = (previous, current) => {
  if (previous === null || previous === undefined || current === null || current === undefined) return null;
  const base = toDecimal(previous);
  if (base.lessThanOrEqualTo(0)) return null;
  return toPercent(toDecimal(current).dividedBy(base).minus(1).times(HUNDRED));
};

// — Tablero de ventas (docs/specs/SPEC_TABLERO.md) —

/** Parte de un total, en %: parte / total × 100, a 2 decimales. Null si el total no es positivo. */
export const sharePercent = (part, whole) => {
  if (part === null || part === undefined || whole === null || whole === undefined) return null;
  const base = toDecimal(whole);
  if (base.lessThanOrEqualTo(0)) return null;
  return toPercent(toDecimal(part).dividedBy(base).times(HUNDRED));
};

/** Importe promedio: importe / cantidad de documentos, redondeado una vez. Null sin documentos. */
export const averageMoney = (amount, count) => (count > 0 ? toMoney(toDecimal(amount ?? 0).dividedBy(new Decimal(String(count)))) : null);
