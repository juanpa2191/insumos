// Un campo por filtro, con "Limpiar". `fields`: [{ key, label, type: 'text' | 'select' | 'date', options?, resets? }].
// `resets`: claves que se limpian al cambiar este campo (el municipio al cambiar el departamento, DEC-040).
import PropTypes from 'prop-types';
import { Button, ClickAwayListener, MenuItem, Paper, Popper, Stack, TextField, Typography } from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import useDateDraft from 'hooks/useDateDraft';
import { parseDateOnly, toDateOnly } from 'utils/dateValue';

// Una fecha escrita a medias no filtra hasta completarse (y no se borra mientras se escribe).
const toStored = (date) => toDateOnly(date) ?? '';

function FilterDate({ field, filters }) {
  const [value, setDraft] = useDateDraft(filters.values[field.key], toStored, parseDateOnly);
  return (
    <DatePicker
      label={field.label}
      value={value}
      onChange={(date) => {
        setDraft(date);
        filters.setValue(field.key, toStored(date));
      }}
      slotProps={{ textField: { fullWidth: true }, field: { clearable: true } }}
    />
  );
}

FilterDate.propTypes = { field: PropTypes.object.isRequired, filters: PropTypes.object.isRequired };

export default function FilterPopper({ anchorEl, onClose, fields, filters }) {
  return (
    <Popper open={Boolean(anchorEl)} anchorEl={anchorEl} placement="bottom-start" sx={{ zIndex: (theme) => theme.zIndex.modal }}>
      {/* Con mousedown y no con click: un desplegable abre su lista (en un portal) al presionar, y el
          click siguiente le llega al documento, no al campo; con click el panel se cerraba al abrir
          cualquier desplegable. Los clics dentro de la lista cuentan como dentro (árbol de React). */}
      <ClickAwayListener onClickAway={onClose} mouseEvent="onMouseDown" touchEvent="onTouchStart">
        <Paper
          sx={{ p: 2, mt: 1, width: { xs: 'calc(100vw - 32px)', sm: 320 }, maxHeight: '70vh', overflowY: 'auto', boxShadow: 8 }}
          role="dialog"
          aria-label="Filtros"
        >
          <Typography variant="h6" sx={{ mb: 2 }}>
            Filtros
          </Typography>
          <Stack spacing={2}>
            {fields.map((field) =>
              field.type === 'date' ? (
                <FilterDate key={field.key} field={field} filters={filters} />
              ) : (
                <TextField
                  key={field.key}
                  label={field.label}
                  select={field.type === 'select'}
                  value={filters.values[field.key] ?? ''}
                  onChange={(e) => {
                    filters.setValue(field.key, e.target.value);
                    (field.resets ?? []).forEach((key) => filters.setValue(key, ''));
                  }}
                >
                  {field.type === 'select' && [
                    <MenuItem key="" value="">
                      Todos
                    </MenuItem>,
                    ...(field.options ?? []).map((option) => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))
                  ]}
                </TextField>
              )
            )}
          </Stack>
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', mt: 2 }}>
            <Button color="inherit" onClick={filters.clear}>
              Limpiar
            </Button>
            <Button variant="contained" onClick={onClose}>
              Cerrar
            </Button>
          </Stack>
        </Paper>
      </ClickAwayListener>
    </Popper>
  );
}

FilterPopper.propTypes = {
  anchorEl: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  fields: PropTypes.array.isRequired,
  filters: PropTypes.object.isRequired
};
