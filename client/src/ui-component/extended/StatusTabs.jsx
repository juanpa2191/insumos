// Pestañas por estado con conteo (DEC-022). Cuentan dentro de los filtros activos. En móvil se reparten
// el ancho completo, para que ninguna quede cortada. Por defecto, los estados de visibilidad (sta_id);
// un workflow pasa sus estados en `tabs` ([{ value, label }], con value null para "Todas"). Una pestaña con
// `count` propio no suma en "Todas" (por ejemplo, la de otro listado).
import PropTypes from 'prop-types';
import { Chip, Stack, Tab, Tabs, useMediaQuery } from '@mui/material';
import { STATUS } from 'utils/constants';

const TABS = [
  { value: null, label: 'Todos' },
  { value: STATUS.ACTIVE, label: 'Activos' },
  { value: STATUS.INACTIVE, label: 'Inactivos' }
];

export default function StatusTabs({ value, onChange, counts = {}, tabs = TABS, ariaLabel = 'Filtrar por estado' }) {
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const countOf = (staId) => (staId === null ? total : (counts[staId] ?? 0));
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  // Más de tres pestañas no caben a 360 px: en móvil se desplazan.
  let variant = 'standard';
  if (isMobile) variant = tabs.length > 3 ? 'scrollable' : 'fullWidth';
  return (
    <Tabs
      value={value ?? 'all'}
      onChange={(_e, next) => onChange(next === 'all' ? null : next)}
      aria-label={ariaLabel}
      variant={variant}
      allowScrollButtonsMobile
      sx={{ '& .MuiTab-root': { minWidth: { xs: 0, sm: 90 }, px: { xs: 0.5, sm: 2 } } }}
    >
      {tabs.map((tab) => (
        <Tab
          key={tab.label}
          value={tab.value ?? 'all'}
          label={
            <Stack direction="row" spacing={{ xs: 0.5, sm: 1 }} sx={{ alignItems: 'center' }}>
              <span>{tab.label}</span>
              <Chip size="small" label={tab.count ?? countOf(tab.value)} />
            </Stack>
          }
        />
      ))}
    </Tabs>
  );
}

StatusTabs.propTypes = {
  value: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  onChange: PropTypes.func.isRequired,
  counts: PropTypes.object,
  tabs: PropTypes.arrayOf(
    PropTypes.shape({ value: PropTypes.oneOfType([PropTypes.number, PropTypes.string]), label: PropTypes.string.isRequired, count: PropTypes.number })
  ),
  ariaLabel: PropTypes.string
};
