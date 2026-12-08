// Buscador de productos de la venta: solo lo que se puede vender a la fecha (search_sale_products), una
// opción por lote con existencia y no vencido, con su vencimiento, marca, laboratorio y registro sanitario
// (DESGLOSE_LOTE_MARCA_REGISTRO), y los servicios. Al abrirlo muestra lo disponible; al escribir, busca por
// código, nombre o código de barras en el servidor. Cada opción dice cuánto queda en ese lote: descuenta lo
// que las líneas de la venta ya toman (`taken`) y oculta el lote que ya se tomó completo.
import PropTypes from 'prop-types';
import { useEffect, useMemo, useState } from 'react';
import { Autocomplete, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { searchSaleProductsAPI } from 'api/requests/salesApi';
import { fDateOnly } from 'utils/formatDate';
import { identityText } from 'utils/lotIdentity';

const EMPTY_TAKEN = new Map();

const availableText = (option) => {
  if (!option.tracksStock) return 'Servicio';
  const lot = [option.lotNumber ? `Lote ${option.lotNumber}` : 'Sin lote', option.expiryDate && `vence ${fDateOnly(option.expiryDate)}`];
  return [...lot, option.available === 1 ? '1 disponible' : `${option.available} disponibles`].filter(Boolean).join(' · ');
};

/** Opciones con lo que queda de cada lote después de lo que ya toman las líneas; sin las agotadas. */
const remainingOptions = (options, taken) =>
  options
    .map((option) => (option.lotId ? { ...option, available: option.available - (taken.get(Number(option.lotId)) ?? 0) } : option))
    .filter((option) => !option.tracksStock || option.available > 0);

export default function SaleProductSearch({ onSelect, date, taken = EMPTY_TAKEN, label = 'Agregar producto', disabled = false }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    setLoading(true);
    const timer = setTimeout(
      () => {
        searchSaleProductsAPI(input.trim() || undefined, date || undefined)
          .then(({ data }) => current && setOptions(data))
          .catch(() => current && setOptions([]))
          .finally(() => current && setLoading(false));
      },
      input.trim() ? 300 : 0
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, input, date]);

  const visible = useMemo(() => remainingOptions(options, taken), [options, taken]);

  return (
    <Autocomplete
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      options={visible}
      value={null}
      inputValue={input}
      onInputChange={(_e, value, reason) => reason !== 'reset' && setInput(value)}
      onChange={(_e, option) => {
        if (!option) return;
        setInput('');
        onSelect(option);
      }}
      filterOptions={(x) => x}
      getOptionLabel={(option) => option.label}
      isOptionEqualToValue={(a, b) => a.value === b.value}
      renderOption={({ key, ...props }, option) => (
        <li key={key} {...props}>
          <Stack sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
              {option.label}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {availableText(option)}
            </Typography>
            {option.tracksStock && identityText(option) && (
              <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
                {identityText(option)}
              </Typography>
            )}
          </Stack>
        </li>
      )}
      loading={loading}
      disabled={disabled}
      noOptionsText={input.trim() ? 'Sin productos disponibles con ese texto' : 'No hay productos disponibles'}
      loadingText="Buscando…"
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          helperText="Un renglón por lote con existencia vendible, y los servicios."
          slotProps={{
            input: {
              ...params.InputProps,
              endAdornment: (
                <>
                  {loading && <CircularProgress size={18} />}
                  {params.InputProps.endAdornment}
                </>
              )
            }
          }}
        />
      )}
    />
  );
}

SaleProductSearch.propTypes = {
  onSelect: PropTypes.func.isRequired,
  date: PropTypes.string,
  taken: PropTypes.instanceOf(Map),
  label: PropTypes.string,
  disabled: PropTypes.bool
};
