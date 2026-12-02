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

/** Suma exacta de importes (ya redondeados). */
export const sumMoney = (values) => values.reduce((acc, value) => acc.plus(toDecimal(value)), new Decimal(0));

/** ¿El porcentaje está en [0, 100]? (una tarifa de IVA puede ser 0). */
export const isRateInRange = (value) => {
  const percent = toPercent(value);
  return percent.greaterThanOrEqualTo(0) && percent.lessThanOrEqualTo(100);
};
