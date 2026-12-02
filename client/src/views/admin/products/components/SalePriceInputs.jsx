// Cajas enlazadas de porcentaje de ganancia y precio de venta (docs/specs/SPEC_PRECIO_GANANCIA.md).
// Al escribir en una, el servidor calcula la otra (DEC-024: el cliente no calcula importes), 300 ms
// después de la última tecla. La caja que la persona tocó manda: queda en `driverName` ('percent' o
// 'price') y, si cambia el costo, se recalcula la otra. Ganancia sobre el costo sin IVA; el precio que
// sale del porcentaje se redondea a peso.
import PropTypes from 'prop-types';
import { useEffect, useRef } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Box } from '@mui/material';
import { calculateSalePriceAPI } from 'api/requests/productsApi';
import DecimalField from 'ui-component/forms/DecimalField';
import MoneyField from 'ui-component/forms/MoneyField';
import { apiErrorMessage, showError } from 'services/ToastService';
import { fPercentText } from 'utils/formatNumber';

const DELAY = 300;
// Con signo, entre −99,99 y 999,99 (DECIMAL(5,2)).
const PERCENT_RANGE = /^(-\d{1,2}(\.\d{1,2})?|\d{1,3}(\.\d{1,2})?)$/;

const hasCost = (cost) => Boolean(cost) && /[1-9]/.test(String(cost));
const formatPercent = (value) => fPercentText(value).replace(' %', '');

/** Pide el cálculo al servidor con espera; descarta respuestas viejas. */
function useCalculator() {
  const timer = useRef(null);
  const seq = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (body, onResult) => {
    clearTimeout(timer.current);
    seq.current += 1;
    const mine = seq.current;
    timer.current = setTimeout(() => {
      calculateSalePriceAPI(body)
        .then(({ data }) => mine === seq.current && onResult(data))
        .catch((err) => mine === seq.current && showError(apiErrorMessage(err, 'No se pudo calcular el precio de venta.')));
    }, DELAY);
  };
}

/** % de ganancia sobre el costo. Sin costo se deshabilita: solo se puede escribir el precio. */
export function ProfitPercentField({
  name,
  priceName,
  driverName,
  cost,
  label = '% ganancia',
  size = 'small',
  helperText,
  placeholder,
  sx,
  fillOnMount = false
}) {
  const { setValue, getValues } = useFormContext();
  const calculate = useCalculator();
  const enabled = hasCost(cost);
  const first = useRef(true);

  const fillPrice = (percent) => {
    if (!percent || !PERCENT_RANGE.test(percent) || !hasCost(cost)) return;
    calculate({ cost, percent }, (data) => setValue(priceName, data.price, { shouldDirty: true, shouldValidate: true }));
  };

  // Si cambia el costo, la caja que la persona no tocó se recalcula. Con `fillOnMount` (la venta, donde
  // el precio siempre está), el porcentaje vacío se llena al aparecer la línea.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (!fillOnMount || getValues(name)) return;
    }
    const driver = getValues(driverName);
    if (driver === 'percent') fillPrice(getValues(name));
    if (driver === 'price') {
      const price = getValues(priceName);
      if (!price) return;
      if (!hasCost(cost)) setValue(name, '', { shouldDirty: true });
      else calculate({ cost, price }, (data) => setValue(name, data.percent ?? '', { shouldDirty: true, shouldValidate: true }));
    }
    // Solo reacciona al costo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cost]);

  return (
    <DecimalField
      name={name}
      label={label}
      size={size}
      scale={2}
      allowNegative
      format={formatPercent}
      invalidMessage="Escribe un porcentaje válido, con máximo dos decimales."
      endAdornment="%"
      disabled={!enabled}
      placeholder={placeholder}
      sx={sx}
      helperText={enabled ? helperText : 'Sin costo'}
      rules={{ validate: { range: (value) => !value || PERCENT_RANGE.test(value) || 'Entre −99,99 y 999,99.' } }}
      onUserChange={(value) => {
        setValue(driverName, 'percent');
        fillPrice(value);
      }}
    />
  );
}

ProfitPercentField.propTypes = {
  name: PropTypes.string.isRequired,
  priceName: PropTypes.string.isRequired,
  driverName: PropTypes.string.isRequired,
  cost: PropTypes.string,
  label: PropTypes.string,
  size: PropTypes.string,
  helperText: PropTypes.node,
  placeholder: PropTypes.string,
  sx: PropTypes.object,
  fillOnMount: PropTypes.bool
};

/** Precio de venta. Al escribirlo, el porcentaje se recalcula (vacío sin costo). Avisa si queda por debajo del costo. */
export function SalePriceField({ name, percentName, driverName, cost, label = 'Precio de venta', size = 'small', rules, placeholder, helperText }) {
  const { setValue } = useFormContext();
  const percent = useWatch({ name: percentName });
  const calculate = useCalculator();
  const below = typeof percent === 'string' && percent.startsWith('-');

  return (
    <MoneyField
      name={name}
      label={label}
      size={size}
      rules={rules}
      placeholder={placeholder}
      helperText={
        below ? (
          <Box component="span" sx={{ color: 'error.main' }}>
            Por debajo del costo
          </Box>
        ) : (
          helperText
        )
      }
      onUserChange={(value) => {
        setValue(driverName, 'price');
        if (!value) {
          setValue(percentName, '', { shouldDirty: true });
          return;
        }
        if (!hasCost(cost)) {
          setValue(percentName, '', { shouldDirty: true });
          return;
        }
        calculate({ cost, price: value }, (data) => setValue(percentName, data.percent ?? '', { shouldDirty: true, shouldValidate: true }));
      }}
    />
  );
}

SalePriceField.propTypes = {
  name: PropTypes.string.isRequired,
  percentName: PropTypes.string.isRequired,
  driverName: PropTypes.string.isRequired,
  cost: PropTypes.string,
  label: PropTypes.string,
  size: PropTypes.string,
  rules: PropTypes.object,
  placeholder: PropTypes.string,
  helperText: PropTypes.node
};
