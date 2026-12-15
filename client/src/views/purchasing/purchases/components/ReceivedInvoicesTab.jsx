// Pestaña "Por verificar" de Compras: facturas electrónicas que llegaron por correo
// (docs/specs/SPEC_FACTURAS_CORREO.md). "Verificar" abre la ventana de compra con la factura cargada; aquí se
// descartan y se reabren. Las acciones salen de `allowedActions` del servidor cruzadas con los permisos.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useState } from 'react';
import { Button, Chip, Stack, Typography } from '@mui/material';
import BlockIcon from '@mui/icons-material/Block';
import FactCheckIcon from '@mui/icons-material/FactCheckOutlined';
import MarkEmailReadIcon from '@mui/icons-material/MarkEmailReadOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import ReplayIcon from '@mui/icons-material/Replay';
import { checkMailAPI, paginationReceivedInvoicesAPI, reopenReceivedInvoiceAPI } from 'api/requests/receivedInvoicesApi';
import useCanDo from 'hooks/useCanDo';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import FilterButton from 'ui-component/extended/FilterButton';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import DiscardInvoiceDialog from './DiscardInvoiceDialog';
import InvoiceMailsDialog from './InvoiceMailsDialog';

const STATE_COLORS = { PENDING: 'warning', REGISTERED: 'success', DISCARDED: 'default' };

/** Avisos de la factura: lo que conviene saber antes de abrirla. */
function InvoiceNotices({ row }) {
  return (
    <>
      {!row.supplierRegistered && row.state === 'PENDING' && (
        <Chip size="small" color="warning" variant="outlined" label="Proveedor nuevo" />
      )}
      {row.existingPurchase && <Chip size="small" color="error" variant="outlined" label={`Ya registrada como ${row.existingPurchase}`} />}
      {row.purchase && <Chip size="small" variant="outlined" label={`${row.purchase.number} · ${row.purchase.stateName}`} />}
    </>
  );
}

InvoiceNotices.propTypes = { row: PropTypes.object.isRequired };

const COLUMNS = [
  {
    field: 'supplier',
    headerName: 'Proveedor',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
          {row.supplierName ?? 'Sin nombre'}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          NIT {row.supplierNit ?? '—'}
        </Typography>
        <InvoiceNotices row={row} />
      </Stack>
    )
  },
  { field: 'invoiceNumber', headerName: 'Factura' },
  { field: 'issueDate', headerName: 'Emitida', sortable: true, render: (row) => fDateOnly(row.issueDate) },
  { field: 'lineCount', headerName: 'Productos', align: 'right' },
  { field: 'total', headerName: 'Total', sortable: true, align: 'right', render: (row) => (row.total ? fMoneyText(row.total) : '—') },
  {
    field: 'state',
    headerName: 'Estado',
    mobile: 'badge',
    render: (row) => <Chip size="small" color={STATE_COLORS[row.state]} label={row.stateName} />
  }
];

const FILTER_FIELDS = [
  {
    key: 'state',
    label: 'Estado',
    type: 'select',
    options: [
      { value: 'PENDING', label: 'Por verificar' },
      { value: 'REGISTERED', label: 'Registradas' },
      { value: 'DISCARDED', label: 'Descartadas' }
    ]
  },
  { key: 'supplier', label: 'Proveedor o NIT', type: 'text' },
  { key: 'invoiceNumber', label: 'Factura', type: 'text' },
  { key: 'dateFrom', label: 'Emitida desde', type: 'date' },
  { key: 'dateTo', label: 'Emitida hasta', type: 'date' }
];

const ONLY_PENDING = { state: 'PENDING' };

export default function ReceivedInvoicesTab({ refreshKey, onVerify, onChanged }) {
  const canDo = useCanDo();
  const filters = useListFilters(ONLY_PENDING);
  const list = useServerList(paginationReceivedInvoicesAPI, { filters: filters.applied, defaultSort: 'issueDate', defaultOrder: -1 });
  const { reload } = list;
  const [discarding, setDiscarding] = useState(null);
  const [showMails, setShowMails] = useState(false);
  const [checking, setChecking] = useState(false);

  // Al guardar una compra desde aquí, la factura sale de la lista.
  useEffect(() => {
    if (refreshKey) reload();
    // Solo al cambiar la clave: `reload` cambia con cada filtro y ya recarga por su cuenta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const canRegister = canDo('purchasing.purchases.create');
  const canDiscard = canDo('purchasing.receivedInvoices.discard');
  const canReopen = canDo('purchasing.receivedInvoices.reopen');

  const actions = useCallback(
    (row) => [
      {
        label: 'Verificar',
        icon: <FactCheckIcon fontSize="small" />,
        tone: 'edit',
        hidden: !canRegister || !row.allowedActions.includes('register'),
        onClick: () => onVerify(row)
      },
      {
        label: 'Descartar',
        icon: <BlockIcon fontSize="small" />,
        tone: 'danger',
        hidden: !canDiscard || !row.allowedActions.includes('discard'),
        onClick: () => setDiscarding(row)
      },
      {
        label: 'Reabrir',
        icon: <ReplayIcon fontSize="small" />,
        tone: 'neutral',
        hidden: !canReopen || !row.allowedActions.includes('reopen'),
        confirm: (r) => ({
          title: `¿Reabrir la factura ${r.invoiceNumber ?? ''}?`,
          message: 'Vuelve a Por verificar.',
          confirmText: 'Reabrir'
        }),
        onClick: async () => {
          try {
            showSuccess((await reopenReceivedInvoiceAPI(row.rinId, newIdempotencyKey())).data.message);
            onChanged();
          } catch (err) {
            showError(apiErrorMessage(err, 'No se pudo reabrir la factura.'));
          }
        }
      }
    ],
    [canRegister, canDiscard, canReopen, onVerify, onChanged]
  );

  const check = async () => {
    setChecking(true);
    try {
      showSuccess((await checkMailAPI()).data.message);
      onChanged();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo revisar el correo.'));
    } finally {
      setChecking(false);
    }
  };

  const onlyPending = filters.activeCount === 1 && filters.applied.state === 'PENDING';

  return (
    <>
      <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap', mt: 1, mb: 1 }}>
        <FilterButton fields={FILTER_FIELDS} filters={filters} />
        <Button startIcon={<MarkEmailReadIcon />} onClick={() => setShowMails(true)}>
          Correos leídos
        </Button>
        {canRegister && (
          <Button startIcon={<RefreshIcon />} onClick={check} disabled={checking}>
            {checking ? 'Revisando…' : 'Revisar correo'}
          </Button>
        )}
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="rinId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        emptyMessage={onlyPending ? 'No hay facturas por verificar.' : 'Ninguna factura coincide con los filtros.'}
      />
      <DiscardInvoiceDialog
        invoice={discarding}
        onClose={() => setDiscarding(null)}
        onDiscarded={() => {
          setDiscarding(null);
          onChanged();
        }}
      />
      {showMails && <InvoiceMailsDialog onClose={() => setShowMails(false)} onCheck={check} checking={checking} canCheck={canRegister} />}
    </>
  );
}

ReceivedInvoicesTab.propTypes = {
  /** Cambia cuando hay que recargar la lista. */
  refreshKey: PropTypes.number.isRequired,
  onVerify: PropTypes.func.isRequired,
  /** Algo cambió: la página recarga la lista y el conteo. */
  onChanged: PropTypes.func.isRequired
};
