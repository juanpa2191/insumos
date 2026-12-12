// Clientes que dejaron de comprar (SPEC_TABLERO, decisión 9): compraron alguna vez y no en los últimos
// N días. En el inicio en pestañas (DESGLOSE_TABLERO_TABS) es una tarjeta con cuántos son en 60 días;
// tocarla abre la tabla en la ventana, y cada cliente abre sus compras mes a mes (drill-down).
import PropTypes from 'prop-types';
import { useMemo, useState } from 'react';
import { Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import { paginationInactiveCustomersAPI } from 'api/requests/dashboardApi';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import { fDateOnly } from 'utils/formatDate';
import useDashboardData from '../useDashboardData';
import Kpi from './Kpi';
import ListDialog from './ListDialog';

const DAY_OPTIONS = [30, 60, 90, 180];
const DEFAULT_DAYS = 60;
const COUNT_PARAMS = { days: DEFAULT_DAYS, first: 0, rows: 1 };

const COLUMNS = [
  {
    field: 'name',
    headerName: 'Cliente',
    mobile: 'title',
    render: (row) => (
      <Stack sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
          {row.name}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {row.document}
        </Typography>
      </Stack>
    )
  },
  { field: 'lastSaleDate', headerName: 'Última compra', render: (row) => fDateOnly(row.lastSaleDate) },
  {
    field: 'daysWithoutSale',
    headerName: 'Días sin comprar',
    align: 'right',
    mobile: 'badge',
    render: (row) => `${row.daysWithoutSale} días`
  },
  { field: 'salesCount', headerName: 'Compras', align: 'right', render: (row) => row.salesCount }
];

function InactiveCustomersList({ onOpenCustomer }) {
  const [days, setDays] = useState(DEFAULT_DAYS);
  const filters = useMemo(() => ({ days }), [days]);
  const list = useServerList(paginationInactiveCustomersAPI, { filters });

  return (
    <>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={days}
        onChange={(_e, value) => value !== null && setDays(value)}
        aria-label="Días sin comprar"
        sx={{ mb: 1, flexWrap: 'wrap' }}
      >
        {DAY_OPTIONS.map((option) => (
          <ToggleButton key={option} value={option} sx={{ minHeight: 40, px: 1.5 }}>
            {option} días
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="cusId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        loading={list.loading}
        actions={(row) => [
          { label: 'Ver sus compras', icon: <QueryStatsIcon fontSize="small" />, tone: 'info', onClick: () => onOpenCustomer(row) }
        ]}
        emptyMessage={`Todos los clientes compraron en los últimos ${days} días.`}
      />
    </>
  );
}

InactiveCustomersList.propTypes = { onOpenCustomer: PropTypes.func.isRequired };

export default function InactiveCustomersKpi({ onOpenCustomer }) {
  const [open, setOpen] = useState(false);
  const { data } = useDashboardData(paginationInactiveCustomersAPI, COUNT_PARAMS);
  const count = data?.total;
  return (
    <>
      <Kpi
        icon={PersonOffIcon}
        label="Clientes que dejaron de comprar"
        value={count === undefined ? '—' : count.toLocaleString('es-CO')}
        detail={`Compraron antes y no en los últimos ${DEFAULT_DAYS} días`}
        tone={count > 0 ? 'warning.dark' : undefined}
        onClick={() => setOpen(true)}
        actionLabel="Ver los clientes que dejaron de comprar"
      />
      <ListDialog
        open={open}
        title="Clientes que dejaron de comprar"
        subtitle="Compraron antes y no han vuelto a comprar en los días elegidos"
        onClose={() => setOpen(false)}
      >
        <InactiveCustomersList
          onOpenCustomer={(row) => {
            setOpen(false);
            onOpenCustomer(row);
          }}
        />
      </ListDialog>
    </>
  );
}

InactiveCustomersKpi.propTypes = { onOpenCustomer: PropTypes.func.isRequired };
