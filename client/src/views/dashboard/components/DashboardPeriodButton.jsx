// Rango de fechas del inicio en el header (DESGLOSE_TABLERO_TABS, tarea 4): solo se muestra en el
// tablero. En el teléfono es un ícono (el header no tiene espacio); desde sm, el ícono y el rango. Abre
// un diálogo con atajos y el rango libre; un rango incompleto o invertido no se aplica.
import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Tooltip,
  Typography,
  useMediaQuery
} from '@mui/material';
import DateRangeIcon from '@mui/icons-material/DateRange';
import DateRangeField from 'ui-component/forms/DateRangeField';
import { fDateOnly } from 'utils/formatDate';
import { localDateText } from '../dashboardOptions';
import useDashboardPeriod, { isValidPeriod } from '../useDashboardPeriod';

/** Atajos: cada uno arma su rango desde hoy. */
const PRESETS = [
  {
    label: 'Este mes',
    range: (today) => ({ from: localDateText(new Date(today.getFullYear(), today.getMonth(), 1)), to: localDateText(today) })
  },
  {
    label: 'Últimos 3 meses',
    range: (today) => ({ from: localDateText(new Date(today.getFullYear(), today.getMonth() - 2, 1)), to: localDateText(today) })
  },
  { label: 'Este año', range: (today) => ({ from: `${today.getFullYear()}-01-01`, to: localDateText(today) }) },
  {
    label: 'Últimos 12 meses',
    range: (today) => ({ from: localDateText(new Date(today.getFullYear(), today.getMonth() - 11, 1)), to: localDateText(today) })
  }
];

export default function DashboardPeriodButton() {
  const { period, setPeriod } = useDashboardPeriod();
  const [draft, setDraft] = useState(null);
  const showText = useMediaQuery((theme) => theme.breakpoints.up('sm'));
  const fullScreen = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const rangeText = `${fDateOnly(period.from)} – ${fDateOnly(period.to)}`;
  const label = `Cambiar el rango de fechas del tablero: ${rangeText}`;
  const open = () => setDraft(period);
  const close = () => setDraft(null);
  const apply = () => {
    setPeriod(draft);
    close();
  };
  const today = new Date();
  const valid = isValidPeriod(draft);

  return (
    <>
      {showText ? (
        <Button
          color="inherit"
          onClick={open}
          startIcon={<DateRangeIcon />}
          aria-label={label}
          sx={{ minHeight: 40, whiteSpace: 'nowrap', textTransform: 'none', fontWeight: 600 }}
        >
          {rangeText}
        </Button>
      ) : (
        <Tooltip title={rangeText}>
          <IconButton color="inherit" onClick={open} aria-label={label}>
            <DateRangeIcon />
          </IconButton>
        </Tooltip>
      )}
      <Dialog
        open={Boolean(draft)}
        onClose={close}
        fullScreen={fullScreen}
        maxWidth="xs"
        fullWidth
        aria-labelledby="dashboard-period-title"
      >
        <DialogTitle id="dashboard-period-title">Rango de fechas del tablero</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {PRESETS.map((preset) => {
                const range = preset.range(today);
                const selected = draft?.from === range.from && draft?.to === range.to;
                return (
                  <Chip
                    key={preset.label}
                    label={preset.label}
                    color={selected ? 'primary' : 'default'}
                    variant={selected ? 'filled' : 'outlined'}
                    onClick={() => setDraft(range)}
                    sx={{ minHeight: 40 }}
                  />
                );
              })}
            </Box>
            {draft && <DateRangeField value={draft} onChange={setDraft} />}
            <Typography variant="caption" color="text.secondary">
              Ventas despachadas y compras confirmadas, sin IVA; las ventas, menos devoluciones. El inventario es siempre el de hoy.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={close} sx={{ minHeight: 44 }}>
            Cancelar
          </Button>
          <Button variant="contained" onClick={apply} disabled={!valid} sx={{ minHeight: 44 }}>
            Aplicar
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
