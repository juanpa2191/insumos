// Drill-down del tablero (SPEC_TABLERO, decisión 10): un solo diálogo con migas de pan. El camino vive
// en la URL (lo maneja SalesDashboard), así el botón atrás sube un nivel. Desde un mes: productos →
// clientes → ventas; desde un producto o un cliente: meses → lo que falte → ventas; desde un grupo
// (decisión 15): productos → clientes → ventas. Desde un día (DESGLOSE_TABLERO_TABS): el periodo es ese
// día, y sigue productos → clientes → ventas.
import PropTypes from 'prop-types';
import { useMemo, useRef } from 'react';
import { Breadcrumbs, Dialog, DialogContent, DialogTitle, IconButton, Link, Stack, Typography, useMediaQuery } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { paginationDashboardSalesAPI } from 'api/requests/dashboardApi';
import useCanDo from 'hooks/useCanDo';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import SaleDetailDialog from 'views/sales/sales/components/SaleDetailDialog';
import { drillFilters, drillView, fMetric, GROUPS, METRICS, stepLabel } from '../dashboardOptions';
import MonthlyView from './MonthlyView';
import RankingView from './RankingView';

const VIEW_TITLES = {
  monthly: 'Ventas por mes',
  products: 'Productos vendidos',
  customers: 'Clientes que compraron',
  sales: 'Ventas'
};

const noop = () => {};

/** La cifra de cada venta es la del producto o del grupo filtrado, o la de toda la venta. */
const metricHeader = (filters) => {
  if (filters.prdId) return 'Del producto';
  if (Object.values(GROUPS).some((group) => filters[group.filter])) return 'Del grupo';
  return 'Neto';
};

/** Las ventas del periodo con los filtros: el último nivel del detalle. También lo abre la pestaña General. */
export function SalesList({ period, filters, metric }) {
  const canDo = useCanDo();
  const detail = useRef(null);
  const listFilters = useMemo(() => ({ ...period, ...filters }), [period, filters]);
  const list = useServerList(paginationDashboardSalesAPI, { filters: listFilters, defaultSort: 'date', defaultOrder: -1 });
  const columns = [
    {
      field: 'number',
      headerName: 'Venta',
      mobile: 'title',
      render: (row) => (
        <Stack sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {row.number}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
            {[fDateOnly(row.date), row.customerName].filter(Boolean).join(' · ')}
          </Typography>
        </Stack>
      )
    },
    { field: 'metric', headerName: metricHeader(filters), align: 'right', mobile: 'badge', render: (row) => fMetric(row, metric) },
    { field: 'total', headerName: 'Total de la venta', align: 'right', render: (row) => fMoneyText(row.total) }
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey="salId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        loading={list.loading}
        actions={
          canDo('sales.sales.view')
            ? (row) => [
                { label: 'Ver venta', icon: <VisibilityIcon fontSize="small" />, tone: 'info', onClick: () => detail.current.show(row) }
              ]
            : undefined
        }
        emptyMessage="No hay ventas con estos filtros."
      />
      {canDo('sales.sales.view') && <SaleDetailDialog ref={detail} onChanged={list.reload} onEdit={noop} />}
    </>
  );
}

SalesList.propTypes = { period: PropTypes.object.isRequired, filters: PropTypes.object.isRequired, metric: PropTypes.string.isRequired };

export default function SalesDrillDialog({ steps, period, metric, onNavigate, onClose }) {
  const fullScreen = useMediaQuery((theme) => theme.breakpoints.down('md'));
  const open = steps.length > 0;
  const view = drillView(steps);
  const [day, filters] = useMemo(() => {
    const { day: picked, ...rest } = drillFilters(steps);
    return [picked, rest];
  }, [steps]);
  const scope = useMemo(() => (day ? { from: day, to: day } : period), [day, period]);
  const go = (more) => onNavigate([...steps, ...(Array.isArray(more) ? more : [more])]);

  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} maxWidth="md" fullWidth aria-labelledby="drill-dialog-title">
      <DialogTitle id="drill-dialog-title" sx={{ pr: 7 }}>
        {VIEW_TITLES[view]}
        <Breadcrumbs aria-label="Camino del detalle" sx={{ mt: 0.5, '& .MuiBreadcrumbs-li': { minWidth: 0 } }}>
          {steps.map((step, index) =>
            index < steps.length - 1 ? (
              <Link
                key={`${step.type}-${step.id}`}
                component="button"
                variant="body2"
                onClick={() => onNavigate(steps.slice(0, index + 1))}
                sx={{ minHeight: 32, textAlign: 'left', textTransform: step.type === 'month' ? 'capitalize' : 'none' }}
              >
                {stepLabel(step)}
              </Link>
            ) : (
              <Typography
                key={`${step.type}-${step.id}`}
                variant="body2"
                color="text.primary"
                sx={{ overflowWrap: 'anywhere', textTransform: step.type === 'month' ? 'capitalize' : 'none' }}
              >
                {stepLabel(step)}
              </Typography>
            )
          )}
        </Breadcrumbs>
        <IconButton aria-label="Cerrar" onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {open && view === 'monthly' && (
          <MonthlyView
            period={scope}
            metric={metric}
            filters={filters}
            onSelect={go}
            showTopProduct={!filters.prdId}
            emptyMessage="Sin ventas en el periodo."
          />
        )}
        {open && view === 'products' && (
          <RankingView
            dimension="product"
            period={scope}
            metric={metric}
            filters={filters}
            limit={20}
            onSelect={go}
            title="productos vendidos"
            emptyMessage="Sin productos vendidos."
          />
        )}
        {open && view === 'customers' && (
          <RankingView
            dimension="customer"
            period={scope}
            metric={metric}
            filters={filters}
            limit={20}
            onSelect={go}
            title="clientes que compraron"
            emptyMessage="Sin clientes con compras."
          />
        )}
        {open && view === 'sales' && <SalesList period={scope} filters={filters} metric={metric} />}
      </DialogContent>
    </Dialog>
  );
}

SalesDrillDialog.propTypes = {
  steps: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string, id: PropTypes.string, label: PropTypes.string })).isRequired,
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  onNavigate: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired
};
