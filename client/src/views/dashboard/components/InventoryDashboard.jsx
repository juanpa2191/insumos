// Inventario del inicio (SPEC_TABLERO, fase 2, alcance 10 y decisiones 17–20): foto de hoy. Valor de
// la existencia al costo, dinero en riesgo por vencimiento con sus tramos (cada uno abre sus lotes),
// productos bajo el mínimo (abre Existencias) y productos sin movimiento.
import PropTypes from 'prop-types';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Skeleton, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import WarehouseIcon from '@mui/icons-material/Warehouse';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { getInventorySummaryAPI, paginationExpiryLotsAPI, paginationIdleProductsAPI } from 'api/requests/dashboardApi';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { METRICS } from '../dashboardOptions';
import useDashboardData from '../useDashboardData';
import BarChart from './BarChart';
import Kpi from './Kpi';
import ListDialog from './ListDialog';
import RankingList from './RankingList';

const STOCK_PATH = '/inventory/stock';
const NO_PARAMS = {};
const IDLE_DAY_OPTIONS = [30, 60, 90, 180];

const unitsText = (units) => `${units.toLocaleString('es-CO')} und.`;
const lotsText = (count) => `${count} ${count === 1 ? 'lote' : 'lotes'}`;

const expiryText = (row) => {
  if (row.daysToExpiry === null) return 'Sin vencimiento';
  if (row.daysToExpiry < 0) return `Venció hace ${-row.daysToExpiry} días`;
  if (row.daysToExpiry === 0) return 'Vence hoy';
  return `Vence en ${row.daysToExpiry} días`;
};

const productCell = (title, subtitle) => (
  <Stack sx={{ minWidth: 0 }}>
    <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
      {title}
    </Typography>
    <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
      {subtitle}
    </Typography>
  </Stack>
);

function ExpiryLotsList({ bucket }) {
  const navigate = useNavigate();
  const filters = useMemo(() => ({ bucket }), [bucket]);
  const list = useServerList(paginationExpiryLotsAPI, { filters });
  const columns = [
    { field: 'productName', headerName: 'Producto', mobile: 'title', render: (row) => productCell(row.productName, [row.productCode, row.lotNumber ? `lote ${row.lotNumber}` : 'sin lote'].join(' · ')) },
    { field: 'expiryDate', headerName: 'Vencimiento', render: (row) => [fDateOnly(row.expiryDate), expiryText(row)].filter(Boolean).join(' · ') },
    { field: 'quantity', headerName: 'Existencia', align: 'right', render: (row) => unitsText(row.quantity) },
    { field: 'value', headerName: 'Valor al costo', align: 'right', mobile: 'badge', render: (row) => (row.value ? fMoneyText(row.value) : 'Sin costo') }
  ];
  return (
    <DataTable
      columns={columns}
      rows={list.rows}
      rowKey="lotId"
      total={list.total}
      page={list.page}
      rowsPerPage={list.rowsPerPage}
      onPageChange={list.setPage}
      onRowsPerPageChange={list.setRowsPerPage}
      loading={list.loading}
      actions={(row) => [
        { label: 'Ver en existencias', icon: <WarehouseIcon fontSize="small" />, tone: 'info', onClick: () => navigate(`${STOCK_PATH}?product=${encodeURIComponent(row.productCode)}`) }
      ]}
      emptyMessage="No hay lotes con existencia en este tramo."
    />
  );
}

ExpiryLotsList.propTypes = { bucket: PropTypes.string.isRequired };

function IdleProductsCard({ onOpenProduct }) {
  const navigate = useNavigate();
  const [days, setDays] = useState(90);
  const filters = useMemo(() => ({ days }), [days]);
  const list = useServerList(paginationIdleProductsAPI, { filters });
  const columns = [
    { field: 'name', headerName: 'Producto', mobile: 'title', render: (row) => productCell(row.name, row.code) },
    { field: 'quantity', headerName: 'Existencia', align: 'right', render: (row) => unitsText(row.quantity) },
    {
      field: 'lastSaleDate',
      headerName: 'Última venta',
      render: (row) => (row.lastSaleDate ? `${fDateOnly(row.lastSaleDate)} · hace ${row.daysWithoutSale} días` : 'Nunca vendido')
    },
    {
      field: 'value',
      headerName: 'Valor detenido',
      align: 'right',
      mobile: 'badge',
      render: (row) => {
        if (!row.value) return 'Sin costo';
        return row.partialCost ? `${fMoneyText(row.value)} *` : fMoneyText(row.value);
      }
    }
  ];
  const actions = (row) => [
    ...(onOpenProduct ? [{ label: 'Ver sus ventas', icon: <QueryStatsIcon fontSize="small" />, tone: 'info', onClick: () => onOpenProduct(row) }] : []),
    { label: 'Ver en existencias', icon: <WarehouseIcon fontSize="small" />, onClick: () => navigate(`${STOCK_PATH}?product=${encodeURIComponent(row.code)}`) }
  ];
  return (
    <MainCard icon={HourglassEmptyIcon} title="Productos sin movimiento" description="Con existencia y sin ventas despachadas en los días elegidos. Primero, los de más dinero detenido al costo.">
      <ToggleButtonGroup exclusive size="small" value={days} onChange={(_e, value) => value !== null && setDays(value)} aria-label="Días sin ventas" sx={{ mb: 1, flexWrap: 'wrap' }}>
        {IDLE_DAY_OPTIONS.map((option) => (
          <ToggleButton key={option} value={option} sx={{ minHeight: 40, px: 1.5 }}>
            {option} días
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey="prdId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        loading={list.loading}
        actions={actions}
        emptyMessage={`Todos los productos con existencia se vendieron en los últimos ${days} días.`}
      />
      <Typography variant="caption" color="text.secondary">
        * Algún lote del producto no tiene costo registrado: el valor es solo el de los lotes con costo.
      </Typography>
    </MainCard>
  );
}

IdleProductsCard.propTypes = { onOpenProduct: PropTypes.func };

export default function InventoryDashboard({ onOpenProduct }) {
  const navigate = useNavigate();
  const { data, loading } = useDashboardData(getInventorySummaryAPI, NO_PARAMS);
  const [bucket, setBucket] = useState(null);
  const buckets = data?.buckets ?? [];
  const selectBucket = (index) => buckets[index]?.lots > 0 && setBucket(buckets[index]);

  const kpis = [
    {
      key: 'value',
      icon: Inventory2Icon,
      label: 'Valor del inventario',
      value: data ? fMoneyText(data.value) : '—',
      detail: data ? [`${unitsText(data.units)} en ${lotsText(data.lotsCount)}, al costo de compra`, data.uncostedUnits ? `${unitsText(data.uncostedUnits)} sin costo` : null].filter(Boolean).join(' · ') : ''
    },
    {
      key: 'risk',
      icon: WarningAmberIcon,
      label: 'Dinero en riesgo por vencimiento',
      value: data ? fMoneyText(data.riskValue) : '—',
      detail: data ? `${unitsText(data.riskUnits)} vencidas o que vencen en ${data.warningMonths} meses` : '',
      tone: data && data.riskUnits > 0 ? 'error.main' : undefined
    },
    {
      key: 'minimum',
      icon: TrendingDownIcon,
      label: 'Productos bajo el mínimo',
      value: data ? data.belowMinimum.toLocaleString('es-CO') : '—',
      detail: 'Toca para verlos en Existencias',
      onClick: () => navigate(`${STOCK_PATH}?level=LOW`),
      actionLabel: 'Ver productos bajo el mínimo en Existencias'
    }
  ];

  const rows = buckets.map((item) => ({ ...item, key: item.key, title: item.label, secondary: `${unitsText(item.units)} · ${lotsText(item.lots)}`, selectable: item.lots > 0 }));

  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' } }}>
        {kpis.map(({ key, ...kpi }) => (
          <Kpi key={key} {...kpi} />
        ))}
      </Box>

      <MainCard icon={EventBusyIcon} title="Inventario por vencimiento" description="Lotes con existencia hoy, por días hasta el vencimiento, valorados al costo de compra.">
        {loading && !data ? (
          <Skeleton variant="rounded" height={260} />
        ) : (
          <Stack spacing={1}>
            <BarChart
              items={buckets}
              labels={buckets.map((item) => item.label)}
              metric={METRICS.VALUE}
              onSelect={selectBucket}
              height={260}
              ariaLabel="Gráfico de barras: valor del inventario por tramo de vencimiento. La lista de abajo tiene las mismas cifras."
            />
            <RankingList rows={rows} metric={METRICS.VALUE} numbered={false} onSelect={(_row, index) => selectBucket(index)} />
          </Stack>
        )}
      </MainCard>

      <IdleProductsCard onOpenProduct={onOpenProduct} />

      <ListDialog open={Boolean(bucket)} title="Lotes con existencia" subtitle={bucket?.label} onClose={() => setBucket(null)}>
        {bucket && <ExpiryLotsList bucket={bucket.key} />}
      </ListDialog>
    </Stack>
  );
}

InventoryDashboard.propTypes = { onOpenProduct: PropTypes.func };
