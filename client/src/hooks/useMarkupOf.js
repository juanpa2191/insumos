// Porcentaje de ganancia de un precio sobre un costo, calculado por el servidor (DEC-024,
// SPEC_PRECIO_GANANCIA): muestra el precio actual del producto frente al costo de la compra.
import { useEffect, useState } from 'react';
import { calculateSalePriceAPI } from 'api/requests/productsApi';

const DELAY = 300;
const hasCost = (cost) => Boolean(cost) && /[1-9]/.test(String(cost));

/**
 * Porcentaje de ganancia de un precio sobre un costo, calculado por el servidor (para mostrar el
 * precio actual del producto frente al costo nuevo). Null mientras no hay respuesta o sin costo.
 */
export default function useMarkupOf(cost, price, enabled) {
  const [percent, setPercent] = useState(null);
  useEffect(() => {
    if (!enabled || !hasCost(cost) || !price) {
      setPercent(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      calculateSalePriceAPI({ cost, price })
        .then(({ data }) => current && setPercent(data.percent))
        .catch(() => current && setPercent(null));
    }, DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [cost, price, enabled]);
  return percent;
}
