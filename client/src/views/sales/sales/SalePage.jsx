// Ventas (docs/specs/SPEC_VENTAS.md): listado con pestañas por estado del workflow (borrador, despachada,
// anulada), filtros según los datos (DEC-040), exportación (DEC-027), registrar venta y detalle con
// despachar y anular. Las acciones de cada fila salen de `allowedActions` del servidor cruzadas con los
// permisos. Despachada: emitir la cuenta de cobro o descargar su PDF (SPEC_COBRO, etapa 1).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { deleteSaleAPI, exportSalesAPI, getSaleFilterOptionsAPI, paginationSalesAPI } from 'api/requests/salesApi';
import useCanDo from 'hooks/useCanDo';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import ExportButton from 'ui-component/extended/ExportButton';
import FilterButton from 'ui-component/extended/FilterButton';
import LastModifiedCell from 'ui-component/extended/LastModifiedCell';
import StatusTabs from 'ui-component/extended/StatusTabs';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import SaleDetailDialog from './components/SaleDetailDialog';
import SaleDialog from './components/SaleDialog';
import SaleLinesPreview from './components/SaleLinesPreview';
import SaleStateChip from './components/SaleStateChip';
import useChargeAccount from 'views/billing/documents/useChargeAccount';
import { STATE_TABS } from './saleOptions';

const COLUMNS = [
  {
    field: 'number',
    headerName: 'Venta',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {row.number}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {row.customerName}
        </Typography>
      </Stack>
    )
  },
  { field: 'deliveryText', headerName: 'Entrega', render: (row) => row.deliveryText || '—' },
  { field: 'saleDate', headerName: 'Fecha', sortable: true, render: (row) => fDateOnly(row.saleDate) },
  { field: 'lineCount', headerName: 'Productos', align: 'right' },
  { field: 'total', headerName: 'Total', sortable: true, align: 'right', render: (row) => fMoneyText(row.total) },
  { field: 'state', headerName: 'Estado', mobile: 'badge', render: (row) => <SaleStateChip state={row.state} name={row.stateName} /> },
  {
    field: 'updatedAt',
    headerName: 'Última modificación',
    sortable: true,
    mobile: 'footer',
    render: (row) => <LastModifiedCell name={row.updatedByName} date={row.updatedAt} />
  }
];

/** Productos de la venta, desplegados bajo su fila (se cargan al desplegar). */
const renderLines = (row) => <SaleLinesPreview salId={row.salId} />;
const linesLabel = (row) => `productos (${row.lineCount})`;

const FILTER_FIELDS = [
  { key: 'number', label: 'Número de venta', type: 'text' },
  { key: 'cusId', label: 'Cliente', type: 'select', facet: true },
  { key: 'prdId', label: 'Producto', type: 'select', facet: true },
  { key: 'lotNumber', label: 'Lote', type: 'text' },
  { key: 'dateFrom', label: 'Desde', type: 'date' },
  { key: 'dateTo', label: 'Hasta', type: 'date' }
];

export default function SalePage() {
  const canDo = useCanDo();
  const editor = useRef(null);
  const detail = useRef(null);
  const filters = useListFilters();
  const [state, setState] = useState(null);
  const listFilters = useMemo(() => ({ ...filters.applied, ...(state ? { state } : {}) }), [filters.applied, state]);
  const list = useServerList(paginationSalesAPI, { filters: listFilters, defaultSort: 'number', defaultOrder: -1 });
  const { reload } = list;
  const [facets, setFacets] = useState({});
  const facetParams = JSON.stringify(listFilters);

  useEffect(() => {
    if (list.loading) return undefined;
    let current = true;
    getSaleFilterOptionsAPI(JSON.parse(facetParams))
      .then(({ data }) => current && setFacets(data))
      .catch((err) => current && showError(apiErrorMessage(err, 'No se pudieron cargar las opciones de los filtros.')));
    return () => {
      current = false;
    };
  }, [facetParams, list.loading]);

  const fields = useMemo(
    () =>
      FILTER_FIELDS.map((field) =>
        field.facet ? { ...field, options: (facets[field.key] ?? []).map((o) => ({ value: o.value, label: `${o.label} (${o.count})` })) } : field
      ),
    [facets]
  );

  const canCreate = canDo('sales.sales.create');
  const canDelete = canDo('sales.sales.delete');
  const canIssue = canDo('billing.documents.issue');
  const canSeeChargeAccounts = canDo('billing.documents.view');
  const chargeAccount = useChargeAccount();
  const { issue, downloadPdf } = chargeAccount;

  const actions = useCallback(
    (row) => [
      { label: 'Ver detalle', icon: <VisibilityIcon fontSize="small" />, tone: 'info', onClick: () => detail.current.show(row) },
      {
        label: 'Editar',
        icon: <EditIcon fontSize="small" />,
        tone: 'edit',
        hidden: !canCreate || !row.allowedActions.includes('edit'),
        onClick: () => editor.current.editItem(row)
      },
      {
        label: 'Emitir cuenta de cobro',
        icon: <ReceiptLongIcon fontSize="small" />,
        tone: 'edit',
        hidden: !canIssue || row.state !== 'DISPATCHED' || Boolean(row.chargeAccount),
        onClick: async () => {
          if (await issue(row)) reload();
        }
      },
      {
        label: row.chargeAccount ? `PDF de la cuenta ${row.chargeAccount.numberText}` : 'PDF de la cuenta de cobro',
        icon: <PictureAsPdfIcon fontSize="small" />,
        tone: 'info',
        hidden: !canSeeChargeAccounts || !row.chargeAccount,
        onClick: () => downloadPdf(row.chargeAccount.bdoId, row.chargeAccount.numberText)
      },
      {
        label: 'Eliminar borrador',
        icon: <DeleteIcon fontSize="small" />,
        tone: 'danger',
        hidden: !canDelete || !row.allowedActions.includes('delete'),
        confirm: (r) => ({ title: `¿Eliminar el borrador ${r.number}?`, message: 'La acción queda registrada.', confirmText: 'Eliminar' }),
        onClick: async () => {
          try {
            showSuccess((await deleteSaleAPI(row.salId)).data.message);
            reload();
          } catch (err) {
            showError(apiErrorMessage(err, 'No se pudo eliminar el borrador.'));
          }
        }
      }
    ],
    [canCreate, canDelete, canIssue, canSeeChargeAccounts, issue, downloadPdf, reload]
  );

  const exportParams = useMemo(() => ({ ...listFilters, sortField: list.sort.field, sortOrder: list.sort.order }), [listFilters, list.sort]);
  const hasFilters = filters.activeCount > 0 || state !== null;

  const newButton = canCreate && (
    <Button variant="contained" startIcon={<AddIcon />} onClick={() => editor.current.newItem()}>
      Registrar venta
    </Button>
  );

  return (
    <MainCard
      icon={PointOfSaleIcon}
      title="Ventas"
      description="Despachos a los clientes. Al despachar, la mercancía sale del inventario del lote elegido."
      hideTitleOnMobile
      actions={
        <Stack direction="row" spacing={1}>
          {canDo('sales.sales.export') && (
            <ExportButton request={exportSalesAPI} params={exportParams} disabled={list.loading || list.total === 0} fileName="ventas" />
          )}
          {newButton}
        </Stack>
      }
    >
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: { md: 'center' }, mb: 1 }}>
        <FilterButton fields={fields} filters={filters} />
        <Box sx={{ minWidth: 0 }}>
          <StatusTabs value={state} onChange={setState} counts={list.response.stateCounts ?? {}} tabs={STATE_TABS} />
        </Box>
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="salId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        renderExpanded={renderLines}
        expandLabel={linesLabel}
        emptyMessage={hasFilters ? 'Ninguna venta coincide con los filtros.' : 'Todavía no hay ventas.'}
        emptyAction={!hasFilters && newButton}
      />
      <SaleDialog ref={editor} onSaved={reload} />
      <SaleDetailDialog ref={detail} onChanged={reload} onEdit={(row) => editor.current.editItem(row)} />
    </MainCard>
  );
}
