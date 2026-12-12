// Indicador del tablero (SPEC_TABLERO): cifra completa, qué cuenta y su comparación. Con onClick, la
// tarjeta entera abre su detalle (área táctil completa).
import PropTypes from 'prop-types';
import { Box, ButtonBase, Paper, Stack, Typography } from '@mui/material';

export default function Kpi({ icon: Icon, label, value, detail, tone, onClick, actionLabel, valueVariant = 'h3' }) {
  const content = (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
      <Box sx={{ color: 'primary.main', bgcolor: 'primary.light', borderRadius: 1, p: 0.75, display: 'flex' }}>
        <Icon fontSize="small" />
      </Box>
      <Stack sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
        <Typography variant={valueVariant} component="p" sx={{ fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
          {value}
        </Typography>
        <Typography variant="caption" color={tone ?? 'text.secondary'}>
          {detail}
        </Typography>
      </Stack>
    </Stack>
  );
  if (!onClick) {
    return (
      <Paper variant="outlined" sx={{ p: 2, height: '100%' }}>
        {content}
      </Paper>
    );
  }
  return (
    <Paper variant="outlined" sx={{ height: '100%', overflow: 'hidden', '&:hover': { borderColor: 'primary.main' } }}>
      <ButtonBase
        onClick={onClick}
        aria-label={actionLabel ?? label}
        focusRipple
        sx={{ p: 2, width: '100%', height: '100%', display: 'block', textAlign: 'left' }}
      >
        {content}
      </ButtonBase>
    </Paper>
  );
}

Kpi.propTypes = {
  icon: PropTypes.elementType.isRequired,
  label: PropTypes.string.isRequired,
  value: PropTypes.node,
  detail: PropTypes.node,
  tone: PropTypes.string,
  onClick: PropTypes.func,
  actionLabel: PropTypes.string,
  valueVariant: PropTypes.oneOf(['h3', 'h4'])
};
