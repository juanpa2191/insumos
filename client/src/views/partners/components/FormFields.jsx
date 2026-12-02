// Campos de formulario de los diálogos de terceros (clientes y proveedores), sobre react-hook-form.
import PropTypes from 'prop-types';
import { Controller } from 'react-hook-form';
import { Divider, Grid, TextField, Typography } from '@mui/material';

export function TextInput({ name, label, rules, required = false, grid = { xs: 12, sm: 6 }, ...props }) {
  return (
    <Grid size={grid}>
      <Controller
        name={name}
        rules={rules}
        render={({ field, fieldState }) => (
          <TextField
            {...field}
            {...props}
            value={field.value ?? ''}
            fullWidth
            label={label}
            required={required}
            error={Boolean(fieldState.error)}
            helperText={fieldState.error?.message ?? props.helperText}
          />
        )}
      />
    </Grid>
  );
}

TextInput.propTypes = {
  name: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  rules: PropTypes.object,
  required: PropTypes.bool,
  grid: PropTypes.object,
  helperText: PropTypes.node
};

export function Section({ title, first = false }) {
  return (
    <Grid size={{ xs: 12 }}>
      {!first && <Divider sx={{ mb: 1 }} />}
      <Typography variant="subtitle1">{title}</Typography>
    </Grid>
  );
}

Section.propTypes = { title: PropTypes.string.isRequired, first: PropTypes.bool };
