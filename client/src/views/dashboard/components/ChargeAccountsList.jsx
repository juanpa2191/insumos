// Detalle de la tarjeta "Cuentas de cobro emitidas" (DESGLOSE_TABLERO_TABS, tarea 5): las cuentas
// vigentes con fecha de emisión en el periodo, en la ventana del tablero (no lleva a otra pantalla).
// Cada una descarga su PDF y, con sales.sales.view, abre su venta. Reutiliza pagination_documents
// (permiso 600, el mismo de la tarjeta).
import PropTypes from 'prop-types';
import { useMemo, useRef } from 'react';
import { Stack, Typography } from '@mui/material';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { paginationDocumentsAPI } from 'api/requests/billingDocumentsApi';
import useCanDo from 'hooks/useCanDo';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import useChargeAccount from 'views/billing/documents/useChargeAccount';
import SaleDetailDialog from 'views/sales/sales/components/SaleDetailDialog';

const noop = () => {};

const COLUMNS = [
  {
    field: 'number',
    headerName: 'Cuenta',
    mobile: 'title',
    render: (row) => (
      <Stack sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {row.numberText}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {[fDateOnly(row.issueDate), row.customerName].filter(Boolean).join(' · ')}
        </Typography>
      </Stack>
    )
  },
  { field: 'saleNumber', headerName: 'Venta', render: (row) => row.saleNumber ?? '' },
  { field: 'dueDate', headerName: 'Vence', render: (row) => fDateOnly(row.dueDate) },
  { field: 'total', headerName: 'Total', align: 'right', mobile: 'badge', render: (row) => fMoneyText(row.total) }
];

export default function ChargeAccountsList({ period }) {
  const canDo = useCanDo();
  const saleDetail = useRef(null);
  const { downloadPdf } = useChargeAccount();
  const canSeeSale = canDo('sales.sales.view');
  const filters = useMemo(() => ({ type: 'CHARGE_ACCOUNT', state: 'ISSUED', dateFrom: period.from, dateTo: period.to }), [period]);
  const list = useServerList(paginationDocumentsAPI, { filters, defaultSort: 'number', defaultOrder: -1 });
  const actions = (row) => [
    ...(canSeeSale && row.salId
      ? [{ label: 'Ver venta', icon: <VisibilityIcon fontSize="small" />, tone: 'info', onClick: () => saleDetail.current.show(row) }]
      : []),
    { label: 'Descargar PDF', icon: <PictureAsPdfIcon fontSize="small" />, onClick: () => downloadPdf(row.bdoId, row.numberText) }
  ];
  return (
    <>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="bdoId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        loading={list.loading}
        actions={actions}
        emptyMessage="No hay cuentas de cobro emitidas en el periodo."
      />
      {canSeeSale && <SaleDetailDialog ref={saleDetail} onChanged={list.reload} onEdit={noop} />}
    </>
  );
}

ChargeAccountsList.propTypes = { period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired };
