// Departamento → municipio (DIVIPOLA) para los formularios de terceros. El departamento es solo un
// filtro del formulario: el servidor guarda el municipio. Los municipios se piden por departamento
// y se guardan en memoria mientras el diálogo está abierto (useMunicipalities.js).
import PropTypes from 'prop-types';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { Autocomplete, Grid, TextField } from '@mui/material';

export default function MunicipalityFields({ prefix = '', departments, municipalities, grid = { xs: 12, sm: 6 } }) {
  const depName = `${prefix}depId`;
  const munName = `${prefix}munId`;
  const { setValue } = useFormContext();
  const depId = useWatch({ name: depName });
  const options = municipalities.of(depId);

  return (
    <>
      <Grid size={grid}>
        <Controller
          name={depName}
          rules={{ required: 'El departamento es requerido.' }}
          render={({ field, fieldState }) => (
            <Autocomplete
              options={departments}
              value={departments.find((d) => d.value === Number(field.value)) ?? null}
              onChange={(_e, option) => {
                if (Number(option?.value) !== Number(field.value)) setValue(munName, null, { shouldDirty: true });
                field.onChange(option?.value ?? '');
                municipalities.load(option?.value);
              }}
              isOptionEqualToValue={(option, value) => option.value === value.value}
              renderInput={(params) => (
                <TextField {...params} label="Departamento" required error={Boolean(fieldState.error)} helperText={fieldState.error?.message} />
              )}
            />
          )}
        />
      </Grid>
      <Grid size={grid}>
        <Controller
          name={munName}
          rules={{ required: 'El municipio es requerido.' }}
          render={({ field, fieldState }) => (
            <Autocomplete
              options={options}
              disabled={!depId}
              value={options.find((m) => m.value === Number(field.value)) ?? null}
              onChange={(_e, option) => field.onChange(option?.value ?? null)}
              isOptionEqualToValue={(option, value) => option.value === value.value}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Municipio"
                  required
                  error={Boolean(fieldState.error)}
                  helperText={fieldState.error?.message ?? (depId ? undefined : 'Elige primero el departamento.')}
                />
              )}
            />
          )}
        />
      </Grid>
    </>
  );
}

MunicipalityFields.propTypes = {
  prefix: PropTypes.string,
  departments: PropTypes.array.isRequired,
  municipalities: PropTypes.shape({ of: PropTypes.func.isRequired, load: PropTypes.func.isRequired }).isRequired,
  grid: PropTypes.object
};
