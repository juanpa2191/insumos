// Buscador de productos de la venta: solo los que se pueden vender a la fecha (search_sale_products):
// con existencia en un lote no vencido, o servicios. Al abrirlo muestra los disponibles; al escribir,
// busca por código, nombre o código de barras en el servidor. Cada opción dice cuánto hay.
import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import { Autocomplete, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { searchSaleProductsAPI } from 'api/requests/salesApi';

const availableText = (option) => {
  if (!option.tracksStock) return 'Servicio';
  return option.available === 1 ? '1 disponible' : `${option.available} disponibles`;
};

export default function SaleProductSearch({ onSelect, date, label = 'Agregar producto', disabled = false }) {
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

  return (
    <Autocomplete
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      options={options}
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
          helperText="Solo productos con existencia vendible y servicios."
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
  label: PropTypes.string,
  disabled: PropTypes.bool
};
