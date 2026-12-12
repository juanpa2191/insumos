// Inicio (docs/specs/SPEC_TABLERO.md; DESGLOSE_TABLERO_TABS): tres pestañas, General, Inventario y
// Clientes y proveedores, cada una visible con algún permiso de lo que contiene (decisión 12). El
// periodo está en la URL y se cambia desde el header (useDashboardPeriod); la pestaña, en ?tab=. Todo
// se mide por valor, salvo el más vendido de Inventario, por unidades. El drill-down de ventas
// (?drill=) es uno solo para las tres pestañas.
import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Stack, Tab, Tabs } from '@mui/material';
import useCanDo from 'hooks/useCanDo';
import GeneralTab from './components/GeneralTab';
import InventoryTab from './components/InventoryTab';
import PartnersTab from './components/PartnersTab';
import SalesDrillDialog from './components/SalesDrillDialog';
import { METRICS } from './dashboardOptions';
import useDashboardPeriod from './useDashboardPeriod';
import useDrillPath from './useDrillPath';

const TABS = [
  { value: 'general', label: 'General' },
  { value: 'inventory', label: 'Inventario' },
  { value: 'partners', label: 'Clientes y proveedores' }
];

export default function DashboardPage() {
  const canDo = useCanDo();
  const [params, setParams] = useSearchParams();
  const { period } = useDashboardPeriod();
  const { steps, navigate, openStep } = useDrillPath();
  const can = {
    sales: canDo('app.dashboard.sales'),
    purchases: canDo('purchasing.purchases.view'),
    stock: canDo('inventory.stock.view'),
    prices: canDo('admin.products.priceHistory'),
    billing: canDo('billing.documents.view'),
    saleDetail: canDo('sales.sales.view')
  };
  const visible = {
    general: can.sales || can.purchases || can.billing,
    inventory: can.sales || can.stock,
    partners: can.sales || can.purchases || can.prices
  };
  const tabs = TABS.filter((tab) => visible[tab.value]);
  const requested = params.get('tab');
  const active = tabs.find((tab) => tab.value === requested)?.value ?? tabs[0]?.value;
  const changeTab = useCallback(
    (_event, value) =>
      setParams((current) => {
        const updated = new URLSearchParams(current);
        updated.set('tab', value);
        updated.delete('drill');
        return updated;
      }),
    [setParams]
  );
  if (!tabs.length) return null;
  const metric = METRICS.VALUE;

  return (
    <Stack spacing={2}>
      <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tabs value={active} onChange={changeTab} variant="scrollable" allowScrollButtonsMobile aria-label="Secciones del tablero">
          {tabs.map((tab) => (
            <Tab
              key={tab.value}
              value={tab.value}
              label={tab.label}
              id={`dashboard-tab-${tab.value}`}
              aria-controls={`dashboard-panel-${tab.value}`}
              sx={{ minHeight: 48 }}
            />
          ))}
        </Tabs>
      </Box>
      <Box role="tabpanel" id={`dashboard-panel-${active}`} aria-labelledby={`dashboard-tab-${active}`}>
        {active === 'general' && <GeneralTab period={period} metric={metric} can={can} onSelect={openStep} />}
        {active === 'inventory' && (
          <InventoryTab period={period} metric={METRICS.UNITS} canSales={can.sales} canStock={can.stock} onSelect={openStep} />
        )}
        {active === 'partners' && <PartnersTab period={period} metric={metric} can={can} onSelect={openStep} />}
      </Box>
      {can.sales && <SalesDrillDialog steps={steps} period={period} metric={metric} onNavigate={navigate} onClose={() => navigate([])} />}
    </Stack>
  );
}
