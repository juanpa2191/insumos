// Formato de importes y porcentajes para los campos de formulario (MoneyField, PercentField).
// Mismo formato que utils/formatMoney.js, pero un valor vacío se muestra vacío (no "—") y el signo
// $ es opcional (el campo ya lo muestra como adorno).
import { fMoneyText as moneyText, fPercentText as percentText } from './formatMoney';

const isEmpty = (value) => value === null || value === undefined || value === '';

/** "1234.50" → "$1.234,50", o "1.234,50" con { symbol: false }. */
export const fMoneyText = (value, { symbol = true } = {}) => {
  if (isEmpty(value)) return '';
  const text = moneyText(value);
  return symbol ? text : text.replace('$', '');
};

/** "19.00" → "19 %". */
export const fPercentText = (value) => (isEmpty(value) ? '' : percentText(value));
