// Pestaña "Facturas": cada factura de compra con lo pagado, su saldo y su estado de pago. Al desplegarla se
// ven sus pagos; "Registrar pago" abre el formulario con la factura ya elegida.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Button, Chip, CircularProgress, Stack, Typography } from '@mui/material';
import PaymentsIcon from '@mui/icons-material/PaymentsOutlined';
import { getInvoicePaymentsAPI, getPayableSuppliersAPI, paginationPayableInvoicesAPI } from 'api/requests/supplierPaymentsApi';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import FilterButton from 'ui-component/extended/FilterButton';
import StatusTabs from 'ui-component/extended/StatusTabs';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { apiErrorMessage, showError } from 'services/ToastService';
import { PAYMENT_STATE_COLORS, PAYMENT_STATE_TABS } from '../paymentOptions';

const COLUMNS = [
  {
    field: 'number',
    headerName: 'Factura',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
          {row.invoiceNumber}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {row.number} · {row.supplierName}
        </Typography>
        {row.purchaseState === 'DRAFT' && (
          <Box>
            <Chip size="small" variant="outlined" color="warning" label="Compra en borrador" sx={{ mt: 0.5 }} />
          </Box>
        )}
      </Stack>
    )
  },
  { field: 'total', headerName: 'Total', sortable: true, align: 'right', render: (row) => fMoneyText(row.total) },
  { field: 'paid', headerName: 'Pagado', align: 'right', render: (row) => fMoneyText(row.paid) },
  {
    field: 'balance',
    headerName: 'Saldo',
    sortable: true,
    align: 'right',
    render: (row) => <Box sx={{ fontWeight: 600 }}>{fMoneyText(row.balance)}</Box>
  },
  { field: 'lastPaymentDate', headerName: 'Último pago', render: (row) => (row.lastPaymentDate ? fDateOnly(row.lastPaymentDate) : '—') },
  {
    field: 'paymentState',
    headerName: 'Estado',
    mobile: 'badge',
    render: (row) => <Chip size="small" color={PAYMENT_STATE_COLORS[row.paymentState]} label={row.paymentStateName} />
  }
];

const supportsText = (count) => {
  if (count === 0) return 'Sin soporte';
  return count === 1 ? '1 soporte' : `${count} soportes`;
};

/** Pagos de una factura, desplegados bajo su fila. */
function InvoicePayments({ invoice, canCreate, onPay, onShow }) {
  const [payments, setPayments] = useState(null);

  useEffect(() => {
    let current = true;
    getInvoicePaymentsAPI(invoice.purId)
      .then(({ data }) => current && setPayments(data))
      .catch((err) => current && showError(apiErrorMessage(err, 'No se pudieron cargar los pagos.')));
    return () => {
      current = false;
    };
  }, [invoice]);

  if (!payments) return <CircularProgress size={24} aria-label="Cargando pagos" />;
  return (
    <Stack spacing={1} sx={{ maxWidth: 720 }}>
      {!payments.length && (
        <Typography variant="body2" color="text.secondary">
          Esta factura no tiene pagos.
        </Typography>
      )}
      {payments.map((payment) => (
        <Button
          key={payment.spmId}
          color="inherit"
          variant="outlined"
          onClick={() => onShow(payment)}
          aria-label={`Ver el pago ${payment.number}`}
          sx={{ justifyContent: 'space-between', textAlign: 'left', textTransform: 'none', gap: 1, minHeight: 44 }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2">
              {payment.number} · {fDateOnly(payment.date)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {payment.methodName}
              {payment.state === 'CANCELLED' ? ' · Anulado' : ` · ${supportsText(payment.attachments.length)}`}
            </Typography>
          </Box>
          <Typography variant="body2" sx={{ fontWeight: 600, textDecoration: payment.state === 'CANCELLED' ? 'line-through' : undefined }}>
            {fMoneyText(payment.invoiceAmount)}
          </Typography>
        </Button>
      ))}
      {canCreate && invoice.paymentState !== 'PAID' && (
        <Button
          startIcon={<PaymentsIcon />}
          variant="contained"
          onClick={() => onPay(invoice)}
          sx={{ minHeight: 44, alignSelf: { sm: 'flex-start' } }}
        >
          Registrar pago
        </Button>
      )}
    </Stack>
  );
}

InvoicePayments.propTypes = {
  invoice: PropTypes.object.isRequired,
  canCreate: PropTypes.bool.isRequired,
  onPay: PropTypes.func.isRequired,
  onShow: PropTypes.func.isRequired
};

const expandLabel = () => 'pagos';

export default function InvoicesTab({ supId, refreshKey, canCreate, onPay, onShow }) {
  const filters = useListFilters(supId ? { supId } : {});
  const [paymentState, setPaymentState] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  // refreshKey no viaja como filtro útil: al cambiar, el listado se vuelve a pedir en la misma página.
  const listFilters = useMemo(() => ({ ...filters.applied, ...(paymentState ? { paymentState } : {}) }), [filters.applied, paymentState]);
  const list = useServerList(paginationPayableInvoicesAPI, { filters: listFilters, defaultSort: 'number', defaultOrder: -1 });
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
      { key: 'number', label: 'Número de compra', type: 'text' }
    ],
    [suppliers]
  );

  const actions = useCallback(
    (row) => [
      {
        label: 'Registrar pago',
        icon: <PaymentsIcon fontSize="small" />,
        tone: 'success',
        hidden: !canCreate || row.paymentState === 'PAID',
        onClick: () => onPay(row)
      }
    ],
    [canCreate, onPay]
  );

  const renderPayments = (row) => <InvoicePayments invoice={row} canCreate={canCreate} onPay={onPay} onShow={onShow} />;

  return (
    <>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { md: 'center' }, mb: 1 }}
      >
        <FilterButton fields={fields} filters={filters} />
        <Typography variant="subtitle1" component="p">
          Por pagar: {fMoneyText(list.response.balance ?? '0.00')}
        </Typography>
        <Box sx={{ minWidth: 0 }}>
          <StatusTabs
            value={paymentState}
            onChange={setPaymentState}
            counts={list.response.stateCounts ?? {}}
            tabs={PAYMENT_STATE_TABS}
            ariaLabel="Filtrar por estado de pago"
          />
        </Box>
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="purId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        renderExpanded={renderPayments}
        expandLabel={expandLabel}
        emptyMessage={
          filters.activeCount || paymentState ? 'Ninguna factura coincide con los filtros.' : 'Todavía no hay facturas de compra.'
        }
      />
    </>
  );
}

InvoicesTab.propTypes = {
  /** Proveedor con el que empieza el filtro (al llegar desde "Por proveedor"). */
  supId: PropTypes.number,
  refreshKey: PropTypes.number.isRequired,
  canCreate: PropTypes.bool.isRequired,
  onPay: PropTypes.func.isRequired,
  onShow: PropTypes.func.isRequired
};
