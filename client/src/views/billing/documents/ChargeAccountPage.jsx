// Documentos de cobro (docs/specs/SPEC_COBRO.md): pestañas por tipo (cuentas de cobro, notas crédito y
// notas débito; DESGLOSE_COBRO_ETAPA2, U4) y por estado, filtros, el PDF, enviar la cuenta por correo
// (SPEC_NOTIFICACIONES, etapa B) y anular con motivo. La cuenta se emite desde la venta; las notas, desde
// la cuenta (borrador → emitida).
import { useCallback, useMemo, useRef, useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import BlockIcon from '@mui/icons-material/Block';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import EmailIcon from '@mui/icons-material/Email';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { deleteNoteAPI, issueNoteAPI, paginationDocumentsAPI } from 'api/requests/billingDocumentsApi';
import useCanDo from 'hooks/useCanDo';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import FilterButton from 'ui-component/extended/FilterButton';
import StatusTabs from 'ui-component/extended/StatusTabs';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import CancelDocumentDialog from './components/CancelDocumentDialog';
import NoteDialog from './components/NoteDialog';
import SendDocumentEmailDialog from './components/SendDocumentEmailDialog';
import useChargeAccount from './useChargeAccount';

const TYPE_TABS = [
  { value: 'CHARGE_ACCOUNT', label: 'Cuentas' },
  { value: 'CREDIT_NOTE', label: 'Notas crédito' },
  { value: 'DEBIT_NOTE', label: 'Notas débito' }
];

const ACCOUNT_STATE_TABS = [
  { value: null, label: 'Todas' },
  { value: 'ISSUED', label: 'Emitidas' },
  { value: 'CANCELLED', label: 'Anuladas' }
];

const NOTE_STATE_TABS = [
  { value: null, label: 'Todas' },
  { value: 'DRAFT', label: 'Borradores' },
  { value: 'ISSUED', label: 'Emitidas' },
  { value: 'CANCELLED', label: 'Anuladas' }
];

const STATE_COLORS = { ISSUED: 'success', DRAFT: 'warning', CANCELLED: 'default' };

const NOUNS = { CHARGE_ACCOUNT: 'cuenta de cobro', CREDIT_NOTE: 'nota crédito', DEBIT_NOTE: 'nota débito' };
const PLURALS = { CHARGE_ACCOUNT: 'cuentas de cobro', CREDIT_NOTE: 'notas crédito', DEBIT_NOTE: 'notas débito' };

const stateColumn = {
  field: 'state',
  headerName: 'Estado',
  mobile: 'badge',
  render: (row) => (
    <Chip size="small" color={STATE_COLORS[row.state]} variant={row.state === 'CANCELLED' ? 'outlined' : 'filled'} label={row.stateName} />
  )
};

const numberColumn = (headerName, caption) => ({
  field: 'number',
  headerName,
  sortable: true,
  mobile: 'title',
  render: (row) => (
    <Stack>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {row.numberText}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        {caption(row)}
      </Typography>
    </Stack>
  )
});

const ACCOUNT_COLUMNS = [
  numberColumn('Cuenta', (row) => row.customerName),
  { field: 'saleNumber', headerName: 'Venta' },
  { field: 'issueDate', headerName: 'Fecha', sortable: true, render: (row) => fDateOnly(row.issueDate) },
  { field: 'dueDate', headerName: 'Vence', sortable: true, render: (row) => fDateOnly(row.dueDate) },
  { field: 'total', headerName: 'Total', sortable: true, align: 'right', render: (row) => fMoneyText(row.total) },
  stateColumn
];

const noteColumns = (type) => [
  numberColumn('Nota', (row) => [row.customerName, row.creditKindName].filter(Boolean).join(' · ')),
  { field: 'parentNumberText', headerName: 'Corrige' },
  { field: 'issueDate', headerName: 'Fecha', sortable: true, render: (row) => fDateOnly(row.issueDate) },
  ...(type === 'DEBIT_NOTE' ? [{ field: 'dueDate', headerName: 'Vence', sortable: true, render: (row) => fDateOnly(row.dueDate) }] : []),
  { field: 'total', headerName: 'Total', sortable: true, align: 'right', render: (row) => fMoneyText(row.total) },
  stateColumn
];

const FILTER_FIELDS = [
  { key: 'number', label: 'Número', type: 'text' },
  { key: 'dateFrom', label: 'Desde', type: 'date' },
  { key: 'dateTo', label: 'Hasta', type: 'date' }
];

export default function ChargeAccountPage() {
  const canDo = useCanDo();
  const filters = useListFilters();
  const [type, setType] = useState('CHARGE_ACCOUNT');
  const [state, setState] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [emailing, setEmailing] = useState(null);
  const [noteTarget, setNoteTarget] = useState(null);
  const listFilters = useMemo(() => ({ ...filters.applied, type, ...(state ? { state } : {}) }), [filters.applied, type, state]);
  const list = useServerList(paginationDocumentsAPI, { filters: listFilters, defaultSort: 'number', defaultOrder: -1 });
  const { reload } = list;
  const { downloadPdf } = useChargeAccount();
  const can = {
    cancel: canDo('billing.documents.cancel'),
    sendEmail: canDo('billing.documents.sendEmail'),
    saveNote: canDo('billing.documents.saveNote'),
    issue: canDo('billing.documents.issue')
  };
  const pdfRef = useRef(downloadPdf);
  pdfRef.current = downloadPdf;
  const isAccount = type === 'CHARGE_ACCOUNT';

  const issueDraft = useCallback(
    async (row) => {
      try {
        const { data } = await issueNoteAPI(row.bdoId, newIdempotencyKey());
        showSuccess(`${data.message} ${data.numberText}.`);
        reload();
        pdfRef.current(data.bdoId, data.numberText);
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudo emitir la nota.'));
      }
    },
    [reload]
  );

  const deleteDraft = useCallback(
    async (row) => {
      try {
        const { data } = await deleteNoteAPI(row.bdoId);
        showSuccess(data.message);
        reload();
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudo eliminar el borrador.'));
      }
    },
    [reload]
  );

  const actions = useCallback(
    (row) => {
      const account = { bdoId: row.parentId ?? row.bdoId, numberText: row.parentNumberText ?? row.numberText };
      const isDraft = row.state === 'DRAFT';
      const isNote = row.type !== 'CHARGE_ACCOUNT';
      return [
        {
          label: 'Descargar PDF',
          icon: <PictureAsPdfIcon fontSize="small" />,
          tone: 'info',
          hidden: isDraft,
          onClick: () => pdfRef.current(row.bdoId, row.numberText)
        },
        {
          label: 'Editar borrador',
          icon: <EditIcon fontSize="small" />,
          tone: 'edit',
          hidden: !isDraft || !can.saveNote,
          onClick: () => setNoteTarget({ type: row.type, account, noteId: row.bdoId })
        },
        {
          label: 'Emitir',
          icon: <TaskAltIcon fontSize="small" />,
          tone: 'success',
          hidden: !isDraft || !can.issue,
          confirm: (r) => ({
            title: `¿Emitir la ${NOUNS[r.type]} por ${fMoneyText(r.total)}?`,
            message: `Corrige la cuenta ${r.parentNumberText} y toma el siguiente número. Si devuelve mercancía que vuelve a existencias, entra al inventario.`,
            confirmText: 'Emitir'
          }),
          onClick: issueDraft
        },
        {
          label: 'Nota crédito',
          icon: <RemoveCircleOutlineIcon fontSize="small" />,
          tone: 'edit',
          hidden: isNote || row.state !== 'ISSUED' || !can.saveNote,
          onClick: () => setNoteTarget({ type: 'CREDIT_NOTE', account })
        },
        {
          label: 'Nota débito',
          icon: <AddCircleOutlineIcon fontSize="small" />,
          tone: 'edit',
          hidden: isNote || row.state !== 'ISSUED' || !can.saveNote,
          onClick: () => setNoteTarget({ type: 'DEBIT_NOTE', account })
        },
        {
          label: 'Enviar por correo',
          icon: <EmailIcon fontSize="small" />,
          tone: 'info',
          hidden: isNote || !can.sendEmail || row.state !== 'ISSUED',
          onClick: () => setEmailing(row)
        },
        {
          label: 'Eliminar borrador',
          icon: <DeleteOutlineIcon fontSize="small" />,
          tone: 'danger',
          hidden: !isDraft || !can.saveNote,
          confirm: { title: '¿Eliminar el borrador?', message: 'La acción queda registrada.', confirmText: 'Eliminar' },
          onClick: deleteDraft
        },
        {
          label: 'Anular',
          icon: <BlockIcon fontSize="small" />,
          tone: 'danger',
          hidden: !can.cancel || row.state !== 'ISSUED',
          onClick: () => setCancelling(row)
        }
      ];
    },
    [can.cancel, can.sendEmail, can.saveNote, can.issue, issueDraft, deleteDraft]
  );

  const columns = useMemo(() => (isAccount ? ACCOUNT_COLUMNS : noteColumns(type)), [isAccount, type]);
  const hasFilters = filters.activeCount > 0 || state !== null;
  const noun = NOUNS[type];
  const emptyHelp = isAccount ? 'Se emiten desde una venta despachada.' : 'Se hacen desde una cuenta de cobro emitida.';
  const emptyMessage = hasFilters ? `Ninguna ${noun} coincide con los filtros.` : `Todavía no hay ${PLURALS[type]}. ${emptyHelp}`;

  return (
    <MainCard
      icon={ReceiptLongIcon}
      title="Documentos de cobro"
      description="Cuentas de cobro emitidas desde las ventas, y las notas crédito y débito que las corrigen."
      hideTitleOnMobile
    >
      <Box sx={{ mb: 1, minWidth: 0 }}>
        <StatusTabs
          value={type}
          onChange={(next) => {
            setType(next ?? 'CHARGE_ACCOUNT');
            setState(null);
          }}
          counts={list.response.typeCounts ?? {}}
          tabs={TYPE_TABS}
          ariaLabel="Tipo de documento"
        />
      </Box>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { md: 'center' }, mb: 1 }}
      >
        <FilterButton fields={FILTER_FIELDS} filters={filters} />
        <Box sx={{ minWidth: 0 }}>
          <StatusTabs
            value={state}
            onChange={setState}
            counts={list.response.stateCounts ?? {}}
            tabs={isAccount ? ACCOUNT_STATE_TABS : NOTE_STATE_TABS}
          />
        </Box>
      </Stack>
      <DataTable
        columns={columns}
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
        emptyMessage={emptyMessage}
      />
      <SendDocumentEmailDialog document={emailing} onClose={() => setEmailing(null)} />
      <NoteDialog
        target={noteTarget}
        onClose={() => setNoteTarget(null)}
        onSaved={(result) => {
          setNoteTarget(null);
          reload();
          if (result.issued) pdfRef.current(result.bdoId, result.numberText);
        }}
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
