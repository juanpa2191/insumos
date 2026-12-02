// Variación de un precio frente al anterior (SPEC_HISTORIAL_PRECIOS), con flecha y color. El porcentaje
// lo calcula el servidor (DEC-024). En el costo, subir es malo (rojo) y bajar es bueno (verde); con
// `neutral`, sin color.
import PropTypes from 'prop-types';
import { Stack, Typography } from '@mui/material';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import { fPercentText } from 'utils/formatMoney';

export default function PriceVariation({ value, neutral = false, variant = 'body2' }) {
  if (value === null || value === undefined) {
    return (
      <Typography variant={variant} color="text.secondary">
        —
      </Typography>
    );
  }
  const down = value.startsWith('-');
  const same = !/[1-9]/.test(value);
  if (same) {
    return (
      <Typography variant={variant} color="text.secondary">
        Igual
      </Typography>
    );
  }
  let color = down ? 'success.main' : 'error.main';
  if (neutral) color = 'text.primary';
  const Icon = down ? ArrowDownwardIcon : ArrowUpwardIcon;
  return (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 0.25, color, justifyContent: 'flex-end' }}>
      <Icon sx={{ fontSize: 16 }} aria-hidden />
      <Typography variant={variant} color="inherit" aria-label={`${down ? 'Bajó' : 'Subió'} ${fPercentText(down ? value.slice(1) : value)}`}>
        {fPercentText(down ? value.slice(1) : value)}
      </Typography>
    </Stack>
  );
}

PriceVariation.propTypes = { value: PropTypes.string, neutral: PropTypes.bool, variant: PropTypes.string };
