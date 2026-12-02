// Pestañas por estado con conteo (DEC-022). Cuentan dentro de los filtros activos. En móvil se reparten
// el ancho completo entre las tres, para que ninguna quede cortada.
import PropTypes from 'prop-types';
import { Chip, Stack, Tab, Tabs, useMediaQuery } from '@mui/material';
import { STATUS } from 'utils/constants';

const TABS = [
  { value: null, label: 'Todos' },
  { value: STATUS.ACTIVE, label: 'Activos' },
  { value: STATUS.INACTIVE, label: 'Inactivos' }
];

export default function StatusTabs({ value, onChange, counts = {} }) {
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const countOf = (staId) => (staId === null ? total : (counts[staId] ?? 0));
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  return (
    <Tabs
      value={value ?? 'all'}
      onChange={(_e, next) => onChange(next === 'all' ? null : next)}
      aria-label="Filtrar por estado"
      variant={isMobile ? 'fullWidth' : 'standard'}
      sx={{ '& .MuiTab-root': { minWidth: { xs: 0, sm: 90 }, px: { xs: 0.5, sm: 2 } } }}
    >
      {TABS.map((tab) => (
        <Tab
          key={tab.label}
          value={tab.value ?? 'all'}
          label={
            <Stack direction="row" spacing={{ xs: 0.5, sm: 1 }} sx={{ alignItems: 'center' }}>
              <span>{tab.label}</span>
              <Chip size="small" label={countOf(tab.value)} />
            </Stack>
          }
        />
      ))}
    </Tabs>
  );
}

StatusTabs.propTypes = { value: PropTypes.number, onChange: PropTypes.func.isRequired, counts: PropTypes.object };
