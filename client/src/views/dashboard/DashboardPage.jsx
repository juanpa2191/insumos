// Inicio (docs/specs/SPEC_TABLERO.md): cada bloque según su permiso (decisión 12). Con
// app.dashboard.sales, el tablero de ventas; con purchasing.purchases.view, las compras por proveedor;
// con inventory.stock.view, el inventario de hoy; con admin.products.priceHistory, la variación de
// precios. El periodo y la métrica valen para ventas y compras (decisión 23).
import PropTypes from 'prop-types';
import { useState } from 'react';
import { Stack, Typography } from '@mui/material';
import useCanDo from 'hooks/useCanDo';
import DashboardFilters from './components/DashboardFilters';
import InventoryDashboard from './components/InventoryDashboard';
import PriceChangesCard from './components/PriceChangesCard';
import PurchasesCard from './components/PurchasesCard';
import SalesDashboard from './components/SalesDashboard';
import { defaultPeriod, METRICS } from './dashboardOptions';
import useDrillPath from './useDrillPath';

function SectionTitle({ children }) {
  return (
    <Typography variant="h4" component="h2" sx={{ pt: 1 }}>
      {children}
    </Typography>
  );
}

SectionTitle.propTypes = { children: PropTypes.node };

export default function DashboardPage() {
  const canDo = useCanDo();
  const { openStep } = useDrillPath();
  const [draft, setDraft] = useState(defaultPeriod);
  const [period, setPeriod] = useState(defaultPeriod);
  const [metric, setMetric] = useState(METRICS.VALUE);
  const sales = canDo('app.dashboard.sales');
  const purchases = canDo('purchasing.purchases.view');
  const stock = canDo('inventory.stock.view');
  const prices = canDo('admin.products.priceHistory');
  if (!sales && !purchases && !stock && !prices) return null;

  // El periodo cambia solo con las dos fechas completas y en orden.
  const changePeriod = (next) => {
    setDraft(next);
    if (next.from && next.to && next.from <= next.to) setPeriod(next);
  };
  const openProduct = sales ? (row) => openStep({ type: 'product', id: String(row.prdId), label: row.name }) : undefined;

  return (
    <Stack spacing={2}>
      {(sales || purchases) && <DashboardFilters draft={draft} onPeriodChange={changePeriod} metric={metric} onMetricChange={setMetric} />}
      {sales && <SectionTitle>Ventas</SectionTitle>}
      {sales && <SalesDashboard period={period} metric={metric} />}
      {purchases && <SectionTitle>Compras</SectionTitle>}
      {purchases && <PurchasesCard period={period} metric={metric} />}
      {stock && <SectionTitle>Inventario hoy</SectionTitle>}
      {stock && <InventoryDashboard onOpenProduct={openProduct} />}
      {prices && <PriceChangesCard />}
    </Stack>
  );
}
