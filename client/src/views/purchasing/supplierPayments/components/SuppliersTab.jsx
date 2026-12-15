// Pestaña "Por proveedor": cuánto se le debe a cada uno. Abre sus facturas en la primera pestaña.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useState } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import ReceiptIcon from '@mui/icons-material/ReceiptLongOutlined';
import { paginationSupplierBalancesAPI } from 'api/requests/supplierPaymentsApi';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import FilterButton from 'ui-component/extended/FilterButton';
import { fMoneyText } from 'utils/formatMoney';

const COLUMNS = [
  {
    field: 'supplier',
    headerName: 'Proveedor',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
          {row.name}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {row.document}
        </Typography>
      </Stack>
    )
  },
  { field: 'openInvoices', headerName: 'Facturas por pagar', align: 'right' },
  {
    field: 'balance',
    headerName: 'Se le debe',
    sortable: true,
    align: 'right',
    render: (row) => <Box sx={{ fontWeight: 600 }}>{fMoneyText(row.balance)}</Box>
  }
];

const FILTER_FIELDS = [{ key: 'supplier', label: 'Proveedor', type: 'text' }];

export default function SuppliersTab({ refreshKey, onOpen }) {
  const filters = useListFilters();
  const list = useServerList(paginationSupplierBalancesAPI, { filters: filters.applied, defaultSort: 'balance', defaultOrder: -1 });
  const { reload } = list;
  const [loadedKey, setLoadedKey] = useState(refreshKey);

  useEffect(() => {
    if (refreshKey === loadedKey) return;
    setLoadedKey(refreshKey);
    reload();
  }, [refreshKey, loadedKey, reload]);

  const actions = useCallback(
    (row) => [{ label: 'Ver sus facturas', icon: <ReceiptIcon fontSize="small" />, tone: 'info', onClick: () => onOpen(row.supId) }],
    [onOpen]
  );

  return (
    <>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { md: 'center' }, mb: 1 }}
      >
        <FilterButton fields={FILTER_FIELDS} filters={filters} />
        <Typography variant="subtitle1" component="p">
          Por pagar: {fMoneyText(list.response.balance ?? '0.00')}
        </Typography>
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="supId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        emptyMessage={filters.activeCount ? 'Ningún proveedor coincide con el filtro.' : 'No se le debe a ningún proveedor.'}
      />
    </>
  );
}

SuppliersTab.propTypes = { refreshKey: PropTypes.number.isRequired, onOpen: PropTypes.func.isRequired };
