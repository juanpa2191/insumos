// Pestaña Clientes y proveedores del inicio (DESGLOSE_TABLERO_TABS, tarea 7): primero las tarjetas
// (mejor cliente, proveedor al que más se compra, devoluciones, clientes que dejaron de comprar y
// variación de precios), después las gráficas (ventas por mes, por grupo, compras por proveedor y
// devoluciones). Todo abre su detalle; las tablas solo aparecen en la ventana.
import PropTypes from 'prop-types';
import { Box, Stack } from '@mui/material';
import BarChartIcon from '@mui/icons-material/BarChart';
import GroupsIcon from '@mui/icons-material/Groups';
import MainCard from 'ui-component/cards/MainCard';
import { METRICS } from '../dashboardOptions';
import InactiveCustomersKpi from './InactiveCustomersKpi';
import MonthlyView from './MonthlyView';
import PriceChangesKpi from './PriceChangesKpi';
import { PurchasesChartCard, TopSupplierKpi } from './Purchases';
import { ReturnsChartCard, ReturnsKpi } from './Returns';
import SalesGroupsCard from './SalesGroupsCard';
import TopRankingKpi from './TopRankingKpi';

export default function PartnersTab({ period, metric, can, onSelect }) {
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' } }}>
        {can.sales && (
          <TopRankingKpi
            dimension="customer"
            period={period}
            metric={metric}
            icon={GroupsIcon}
            label="Cliente que más compra"
            listTitle="Clientes que más compran"
            emptyText="Sin ventas en el periodo"
            onSelect={onSelect}
          />
        )}
        {can.purchases && <TopSupplierKpi period={period} metric={metric} />}
        {can.sales && <ReturnsKpi period={period} metric={metric} />}
        {can.sales && (
          <InactiveCustomersKpi onOpenCustomer={(row) => onSelect({ type: 'customer', id: String(row.cusId), label: row.name })} />
        )}
        {can.prices && <PriceChangesKpi />}
      </Box>

      {can.sales && (
        <MainCard
          icon={BarChartIcon}
          title="Ventas por mes"
          description="Toca un mes para ver sus productos, clientes y ventas."
          sx={{ mb: 0 }}
        >
          <MonthlyView
            compact
            period={period}
            metric={metric}
            onSelect={onSelect}
            emptyMessage="No hay ventas despachadas en el periodo."
          />
        </MainCard>
      )}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
        {can.sales && <SalesGroupsCard period={period} metric={metric} onSelect={onSelect} />}
        {can.purchases && <PurchasesChartCard period={period} metric={metric} />}
        {can.sales && <ReturnsChartCard period={period} metric={metric} />}
      </Box>
    </Stack>
  );
}

PartnersTab.propTypes = {
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  can: PropTypes.shape({ sales: PropTypes.bool, purchases: PropTypes.bool, prices: PropTypes.bool }).isRequired,
  onSelect: PropTypes.func.isRequired
};
