// Clientes que dejaron de comprar (SPEC_TABLERO, decisión 9): compraron alguna vez y no en los últimos
// N días. Tocar uno abre sus compras mes a mes (drill-down).
import PropTypes from 'prop-types';
import { useMemo, useState } from 'react';
import { Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import { paginationInactiveCustomersAPI } from 'api/requests/dashboardApi';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import { fDateOnly } from 'utils/formatDate';

const DAY_OPTIONS = [30, 60, 90, 180];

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
  { field: 'daysWithoutSale', headerName: 'Días sin comprar', align: 'right', mobile: 'badge', render: (row) => `${row.daysWithoutSale} días` },
  { field: 'salesCount', headerName: 'Compras', align: 'right', render: (row) => row.salesCount }
];

export default function InactiveCustomersCard({ onOpenCustomer }) {
  const [days, setDays] = useState(60);
  const filters = useMemo(() => ({ days }), [days]);
  const list = useServerList(paginationInactiveCustomersAPI, { filters });

  return (
    <MainCard icon={PersonOffIcon} title="Clientes que dejaron de comprar" description="Compraron antes y no han vuelto a comprar en los días elegidos.">
      <ToggleButtonGroup exclusive size="small" value={days} onChange={(_e, value) => value !== null && setDays(value)} aria-label="Días sin comprar" sx={{ mb: 1, flexWrap: 'wrap' }}>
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
        actions={(row) => [{ label: 'Ver sus compras', icon: <QueryStatsIcon fontSize="small" />, tone: 'info', onClick: () => onOpenCustomer(row) }]}
        emptyMessage={`Todos los clientes compraron en los últimos ${days} días.`}
      />
    </MainCard>
  );
}

InactiveCustomersCard.propTypes = { onOpenCustomer: PropTypes.func.isRequired };
