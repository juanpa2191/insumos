// Periodo y métrica del inicio (SPEC_TABLERO, decisión 23): valen para ventas, devoluciones y compras.
// El inventario es la foto de hoy y no los usa.
import PropTypes from 'prop-types';
import { Box, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import DateRangeField from 'ui-component/forms/DateRangeField';
import { METRIC_OPTIONS, METRICS } from '../dashboardOptions';

export default function DashboardFilters({ draft, onPeriodChange, metric, onMetricChange }) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' } }}>
        <Box sx={{ flex: 1, maxWidth: { md: 480 } }}>
          <DateRangeField value={draft} onChange={onPeriodChange} />
        </Box>
        <ToggleButtonGroup exclusive size="small" value={metric} onChange={(_e, value) => value && onMetricChange(value)} aria-label="Medir por">
          {METRIC_OPTIONS.map((option) => (
            <ToggleButton key={option.value} value={option.value} sx={{ minHeight: 40, px: 2 }}>
              {option.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
          Ventas despachadas y compras confirmadas, sin IVA; las ventas, menos devoluciones. Toca una barra o un renglón para ver el detalle.
        </Typography>
      </Stack>
    </Paper>
  );
}

DashboardFilters.propTypes = {
  draft: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  onPeriodChange: PropTypes.func.isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  onMetricChange: PropTypes.func.isRequired
};
