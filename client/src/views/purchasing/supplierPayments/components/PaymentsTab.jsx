// Pestaña "Pagos": todos los pagos a proveedores, con sus facturas y sus soportes, y la exportación.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { exportSupplierPaymentsAPI, getPayableSuppliersAPI, paginationSupplierPaymentsAPI } from 'api/requests/supplierPaymentsApi';
import useCanDo from 'hooks/useCanDo';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import ExportButton from 'ui-component/extended/ExportButton';
import FilterButton from 'ui-component/extended/FilterButton';
import StatusTabs from 'ui-component/extended/StatusTabs';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { apiErrorMessage, showError } from 'services/ToastService';
import { METHOD_OPTIONS, STATE_TABS, SUPPORT_OPTIONS } from '../paymentOptions';

const invoicesText = (row) => row.invoices.map((invoice) => invoice.invoiceNumber).join(', ');

// Un pago anulado ya no necesita soporte: no se marca.
const supportsCell = (row) => {
  if (row.attachments.length) return row.attachments.length;
  return row.state === 'REGISTERED' ? <Chip size="small" variant="outlined" color="warning" label="Sin soporte" /> : '—';
};

const COLUMNS = [
  {
    field: 'number',
    headerName: 'Pago',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {row.number}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {row.supplierName}
        </Typography>
      </Stack>
    )
  },
  { field: 'date', headerName: 'Fecha', sortable: true, render: (row) => fDateOnly(row.date) },
  { field: 'methodName', headerName: 'Medio' },
  { field: 'invoices', headerName: 'Facturas', render: (row) => <Box sx={{ overflowWrap: 'anywhere' }}>{invoicesText(row)}</Box> },
  { field: 'amount', headerName: 'Valor', sortable: true, align: 'right', render: (row) => fMoneyText(row.amount) },
  {
    field: 'attachments',
    headerName: 'Soportes',
    render: supportsCell
  },
  {
    field: 'state',
    headerName: 'Estado',
    mobile: 'badge',
    render: (row) => <Chip size="small" color={row.state === 'REGISTERED' ? 'success' : 'default'} label={row.stateName} />
  }
];

export default function PaymentsTab({ refreshKey, onShow }) {
  const canDo = useCanDo();
  const filters = useListFilters();
  const [state, setState] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const listFilters = useMemo(() => ({ ...filters.applied, ...(state ? { state } : {}) }), [filters.applied, state]);
  const list = useServerList(paginationSupplierPaymentsAPI, { filters: listFilters, defaultSort: 'number', defaultOrder: -1 });
  const { reload } = list;
  const [loadedKey, setLoadedKey] = useState(refreshKey);

  useEffect(() => {
    if (refreshKey === loadedKey) return;
    setLoadedKey(refreshKey);
    reload();
  }, [refreshKey, loadedKey, reload]);

  useEffect(() => {
    getPayableSuppliersAPI()
      .then(({ data }) => setSuppliers(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los proveedores.')));
  }, []);

  const fields = useMemo(
    () => [
      { key: 'supId', label: 'Proveedor', type: 'select', options: suppliers.map((s) => ({ value: s.supId, label: s.name })) },
      { key: 'invoiceNumber', label: 'Factura', type: 'text' },
      { key: 'reference', label: 'Comprobante', type: 'text' },
      { key: 'number', label: 'Número de pago', type: 'text' },
      { key: 'method', label: 'Medio de pago', type: 'select', options: METHOD_OPTIONS },
      { key: 'support', label: 'Soporte', type: 'select', options: SUPPORT_OPTIONS },
      { key: 'dateFrom', label: 'Desde', type: 'date' },
      { key: 'dateTo', label: 'Hasta', type: 'date' }
    ],
    [suppliers]
  );

  const actions = useCallback(
    (row) => [{ label: 'Ver detalle', icon: <VisibilityIcon fontSize="small" />, tone: 'info', onClick: () => onShow(row) }],
    [onShow]
  );
  const exportParams = useMemo(
    () => ({ ...listFilters, sortField: list.sort.field, sortOrder: list.sort.order }),
    [listFilters, list.sort]
  );

  return (
    <>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { md: 'center' }, mb: 1 }}
      >
        <Stack direction="row" spacing={1}>
          <FilterButton fields={fields} filters={filters} />
          {canDo('purchasing.supplierPayments.export') && (
            <ExportButton
              request={exportSupplierPaymentsAPI}
              params={exportParams}
              disabled={list.loading || list.total === 0}
              fileName="pagos_a_proveedores"
            />
          )}
        </Stack>
        <Box sx={{ minWidth: 0 }}>
          <StatusTabs value={state} onChange={setState} counts={list.response.stateCounts ?? {}} tabs={STATE_TABS} />
        </Box>
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="spmId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        emptyMessage={filters.activeCount || state ? 'Ningún pago coincide con los filtros.' : 'Todavía no hay pagos registrados.'}
      />
    </>
  );
}

PaymentsTab.propTypes = { refreshKey: PropTypes.number.isRequired, onShow: PropTypes.func.isRequired };
