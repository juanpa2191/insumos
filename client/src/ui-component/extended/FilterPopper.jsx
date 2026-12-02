// Un campo por filtro, con "Limpiar". `fields`: [{ key, label, type: 'text' | 'select', options?, resets? }].
// `resets`: claves que se limpian al cambiar este campo (el municipio al cambiar el departamento, DEC-040).
import PropTypes from 'prop-types';
import { Button, ClickAwayListener, MenuItem, Paper, Popper, Stack, TextField, Typography } from '@mui/material';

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
            {fields.map((field) => (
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
            ))}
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
