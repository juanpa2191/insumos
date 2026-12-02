// Buscador de productos por código, nombre o código de barras, con búsqueda en el servidor
// (get_products_select?search=). Entrega el producto elegido y se limpia.
import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import { Autocomplete, CircularProgress, TextField } from '@mui/material';
import { searchProductsAPI } from 'api/requests/productsApi';

export default function ProductSearch({ onSelect, label = 'Agregar producto', disabled = false, filter }) {
  const [input, setInput] = useState('');
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const text = input.trim();
    if (text.length < 2) {
      setOptions([]);
      return undefined;
    }
    let current = true;
    setLoading(true);
    const timer = setTimeout(() => {
      searchProductsAPI(text)
        .then(({ data }) => current && setOptions(filter ? data.filter(filter) : data))
        .catch(() => current && setOptions([]))
        .finally(() => current && setLoading(false));
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [input, filter]);

  return (
    <Autocomplete
      options={options}
      value={null}
      inputValue={input}
      onInputChange={(_e, value, reason) => reason !== 'reset' && setInput(value)}
      onChange={(_e, option) => {
        if (!option) return;
        setInput('');
        setOptions([]);
        onSelect(option);
      }}
      filterOptions={(x) => x}
      getOptionLabel={(option) => option.label}
      isOptionEqualToValue={(a, b) => a.value === b.value}
      loading={loading}
      disabled={disabled}
      noOptionsText={input.trim().length < 2 ? 'Escribe al menos 2 letras' : 'Sin resultados'}
      loadingText="Buscando…"
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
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

ProductSearch.propTypes = {
  onSelect: PropTypes.func.isRequired,
  label: PropTypes.string,
  disabled: PropTypes.bool,
  filter: PropTypes.func
};
