// Ventas por grupo (SPEC_TABLERO, fase 2, alcance 8): categoría, marca, laboratorio o municipio de
// entrega. Tocar un grupo abre el drill-down: productos → clientes → ventas (decisión 15).
import PropTypes from 'prop-types';
import { useState } from 'react';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import CategoryIcon from '@mui/icons-material/Category';
import MainCard from 'ui-component/cards/MainCard';
import { GROUP_OPTIONS, METRICS } from '../dashboardOptions';
import RankingView from './RankingView';

export default function SalesGroupsCard({ period, metric, onSelect }) {
  const [group, setGroup] = useState(GROUP_OPTIONS[0].value);
  const label = GROUP_OPTIONS.find((option) => option.value === group).label.toLowerCase();
  return (
    <MainCard
      icon={CategoryIcon}
      title="Ventas por grupo"
      description="Marca y laboratorio: los del lote vendido o, sin dato, los del producto. Municipio: el de entrega."
      sx={{ mb: 0 }}
    >
      <ToggleButtonGroup
        exclusive
        size="small"
        value={group}
        onChange={(_e, value) => value && setGroup(value)}
        aria-label="Agrupar por"
        sx={{ mb: 1, flexWrap: 'wrap' }}
      >
        {GROUP_OPTIONS.map((option) => (
          <ToggleButton key={option.value} value={option.value} sx={{ minHeight: 40, px: 1.5 }}>
            {option.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <RankingView
        compact
        dimension={group}
        period={period}
        metric={metric}
        onSelect={onSelect}
        title={`ventas por ${label}`}
        emptyMessage="No hay ventas despachadas en el periodo."
      />
    </MainCard>
  );
}

SalesGroupsCard.propTypes = {
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  onSelect: PropTypes.func.isRequired
};
