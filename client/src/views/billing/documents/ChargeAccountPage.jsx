// Cuentas de cobro (docs/specs/SPEC_COBRO.md, etapa 1): las emitidas desde las ventas despachadas, con
// pestañas por estado, filtros, el PDF y anular con motivo. Se emiten desde la venta.
import { useCallback, useMemo, useRef, useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import BlockIcon from '@mui/icons-material/Block';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { paginationDocumentsAPI } from 'api/requests/billingDocumentsApi';
import useCanDo from 'hooks/useCanDo';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import FilterButton from 'ui-component/extended/FilterButton';
import StatusTabs from 'ui-component/extended/StatusTabs';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import CancelDocumentDialog from './components/CancelDocumentDialog';
import useChargeAccount from './useChargeAccount';

const STATE_TABS = [
  { value: null, label: 'Todas' },
  { value: 'ISSUED', label: 'Emitidas' },
  { value: 'CANCELLED', label: 'Anuladas' }
];

const COLUMNS = [
  {
    field: 'number',
    headerName: 'Cuenta',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {row.numberText}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {row.customerName}
        </Typography>
      </Stack>
    )
  },
  { field: 'saleNumber', headerName: 'Venta' },
  { field: 'issueDate', headerName: 'Fecha', sortable: true, render: (row) => fDateOnly(row.issueDate) },
  { field: 'dueDate', headerName: 'Vence', sortable: true, render: (row) => fDateOnly(row.dueDate) },
  { field: 'total', headerName: 'Total', sortable: true, align: 'right', render: (row) => fMoneyText(row.total) },
  {
    field: 'state',
    headerName: 'Estado',
    mobile: 'badge',
    render: (row) => (
      <Chip size="small" color={row.state === 'ISSUED' ? 'success' : 'default'} variant={row.state === 'CANCELLED' ? 'outlined' : 'filled'} label={row.stateName} />
    )
  }
];

const FILTER_FIELDS = [
  { key: 'number', label: 'Número de cuenta', type: 'text' },
  { key: 'dateFrom', label: 'Desde', type: 'date' },
  { key: 'dateTo', label: 'Hasta', type: 'date' }
];

export default function ChargeAccountPage() {
  const canDo = useCanDo();
  const filters = useListFilters();
  const [state, setState] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const listFilters = useMemo(() => ({ ...filters.applied, ...(state ? { state } : {}) }), [filters.applied, state]);
  const list = useServerList(paginationDocumentsAPI, { filters: listFilters, defaultSort: 'number', defaultOrder: -1 });
  const { reload } = list;
  const { downloadPdf } = useChargeAccount();
  const canCancel = canDo('billing.documents.cancel');
  const pdfRef = useRef(downloadPdf);
  pdfRef.current = downloadPdf;

  const actions = useCallback(
    (row) => [
      {
        label: 'Descargar PDF',
        icon: <PictureAsPdfIcon fontSize="small" />,
        tone: 'info',
        onClick: () => pdfRef.current(row.bdoId, row.numberText)
      },
      {
        label: 'Anular',
        icon: <BlockIcon fontSize="small" />,
        tone: 'danger',
        hidden: !canCancel || row.state !== 'ISSUED',
        onClick: () => setCancelling(row)
      }
    ],
    [canCancel]
  );

  const hasFilters = filters.activeCount > 0 || state !== null;

  return (
    <MainCard
      icon={ReceiptLongIcon}
      title="Cuentas de cobro"
      description="Las cuentas de cobro emitidas. Se emiten desde una venta despachada."
      hideTitleOnMobile
    >
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: { md: 'center' }, mb: 1 }}>
        <FilterButton fields={FILTER_FIELDS} filters={filters} />
        <Box sx={{ minWidth: 0 }}>
          <StatusTabs value={state} onChange={setState} counts={list.response.stateCounts ?? {}} tabs={STATE_TABS} />
        </Box>
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="bdoId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        emptyMessage={hasFilters ? 'Ninguna cuenta de cobro coincide con los filtros.' : 'Todavía no hay cuentas de cobro. Se emiten desde una venta despachada.'}
      />
      <CancelDocumentDialog
        document={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={() => {
          setCancelling(null);
          reload();
        }}
      />
    </MainCard>
  );
}
