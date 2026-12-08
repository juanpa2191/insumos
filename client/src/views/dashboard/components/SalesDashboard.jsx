// Tablero de ventas del inicio (docs/specs/SPEC_TABLERO.md, fases 1 y 2): indicadores, ventas por mes
// con el producto de cada mes, productos y clientes que más venden, ventas por grupo, devoluciones y
// clientes que dejaron de comprar. Toda cifra abre su detalle (drill-down) en SalesDrillDialog; el
// camino va en la URL (useDrillPath), así el botón atrás sube un nivel.
import PropTypes from 'prop-types';
import { Box, Stack } from '@mui/material';
import BarChartIcon from '@mui/icons-material/BarChart';
import GroupsIcon from '@mui/icons-material/Groups';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import MainCard from 'ui-component/cards/MainCard';
import { METRICS } from '../dashboardOptions';
import useDrillPath from '../useDrillPath';
import InactiveCustomersCard from './InactiveCustomersCard';
import MonthlyView from './MonthlyView';
import RankingView from './RankingView';
import ReturnsCard from './ReturnsCard';
import SalesDrillDialog from './SalesDrillDialog';
import SalesGroupsCard from './SalesGroupsCard';
import SalesKpis from './SalesKpis';

export default function SalesDashboard({ period, metric }) {
  const { steps, navigate, openStep } = useDrillPath();
  const close = () => navigate([]);

  return (
    <Stack spacing={2}>
      <SalesKpis period={period} />

      <MainCard icon={BarChartIcon} title="Ventas por mes" description="Con el producto más vendido de cada mes.">
        <MonthlyView period={period} metric={metric} onSelect={openStep} emptyMessage="No hay ventas despachadas en el periodo." />
      </MainCard>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
        <MainCard icon={Inventory2Icon} title="Productos más vendidos" description="Los 10 primeros del periodo.">
          <RankingView dimension="product" period={period} metric={metric} onSelect={openStep} title="productos con más ventas" emptyMessage="No hay productos vendidos en el periodo." />
        </MainCard>
        <MainCard icon={GroupsIcon} title="Clientes que más compran" description="Los 10 primeros del periodo.">
          <RankingView dimension="customer" period={period} metric={metric} onSelect={openStep} title="clientes con más compras" emptyMessage="No hay clientes con compras en el periodo." />
        </MainCard>
      </Box>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
        <SalesGroupsCard period={period} metric={metric} onSelect={openStep} />
        <ReturnsCard period={period} metric={metric} />
      </Box>

      <InactiveCustomersCard onOpenCustomer={(row) => openStep({ type: 'customer', id: String(row.cusId), label: row.name })} />

      <SalesDrillDialog steps={steps} period={period} metric={metric} onNavigate={navigate} onClose={close} />
    </Stack>
  );
}

SalesDashboard.propTypes = {
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired
};
