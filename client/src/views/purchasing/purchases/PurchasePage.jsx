// Compras (docs/specs/SPEC_COMPRAS.md): listado con pestañas por estado del workflow (borrador,
// confirmada, anulada), filtros según los datos (DEC-040), exportación (DEC-027), registrar compra y
// detalle con confirmar y anular. Las acciones de cada fila salen de `allowedActions` del servidor
// cruzadas con los permisos. La primera pestaña, "Por verificar" (?tab=received), es la bandeja de facturas que
// llegan por correo (SPEC_FACTURAS_CORREO).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Button, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { deletePurchaseAPI, exportPurchasesAPI, getPurchaseFilterOptionsAPI, paginationPurchasesAPI } from 'api/requests/purchasesApi';
import { paginationReceivedInvoicesAPI } from 'api/requests/receivedInvoicesApi';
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
import PurchaseDetailDialog from './components/PurchaseDetailDialog';
import PurchaseDialog from './components/PurchaseDialog';
import PurchaseLinesPreview from './components/PurchaseLinesPreview';
import PurchaseStateChip from './components/PurchaseStateChip';
import ReceivedInvoicesTab from './components/ReceivedInvoicesTab';
import { STATE_TABS } from './purchaseOptions';

const COLUMNS = [
  {
    field: 'number',
    headerName: 'Compra',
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
  { field: 'invoiceNumber', headerName: 'Factura' },
  { field: 'invoiceDate', headerName: 'Fecha de pago', sortable: true, render: (row) => fDateOnly(row.invoiceDate) },
  { field: 'lineCount', headerName: 'Productos', align: 'right' },
  { field: 'total', headerName: 'Total', sortable: true, align: 'right', render: (row) => fMoneyText(row.total) },
  { field: 'state', headerName: 'Estado', mobile: 'badge', render: (row) => <PurchaseStateChip state={row.state} name={row.stateName} /> },
  {
    field: 'updatedAt',
    headerName: 'Última modificación',
    sortable: true,
    mobile: 'footer',
    render: (row) => <LastModifiedCell name={row.updatedByName} date={row.updatedAt} />
  }
];

/** Productos de la compra, desplegados bajo su fila (se cargan al desplegar). */
const renderLines = (row) => <PurchaseLinesPreview purId={row.purId} />;
const linesLabel = (row) => `productos (${row.lineCount})`;

const FILTER_FIELDS = [
  { key: 'number', label: 'Número de compra', type: 'text' },
  { key: 'invoiceNumber', label: 'Factura', type: 'text' },
  { key: 'supId', label: 'Proveedor', type: 'select', facet: true },
  { key: 'prdId', label: 'Producto', type: 'select', facet: true },
  { key: 'dateFrom', label: 'Pago desde', type: 'date' },
  { key: 'dateTo', label: 'Pago hasta', type: 'date' }
];

/** Pestaña de las facturas por correo: no es un estado de la compra. */
const RECEIVED = 'RECEIVED';
const RECEIVED_PARAM = 'received';

export default function PurchasePage() {
  const canDo = useCanDo();
  const editor = useRef(null);
  const detail = useRef(null);
  const filters = useListFilters();
  const [state, setState] = useState(null);
  const listFilters = useMemo(() => ({ ...filters.applied, ...(state ? { state } : {}) }), [filters.applied, state]);
  const list = useServerList(paginationPurchasesAPI, { filters: listFilters, defaultSort: 'number', defaultOrder: -1 });
  const { reload } = list;
  // "Por verificar" va en la URL: el aviso de la campana abre Compras en esa pestaña.
  const [params, setParams] = useSearchParams();
  const showReceived = params.get('tab') === RECEIVED_PARAM;
  const [pendingInvoices, setPendingInvoices] = useState(0);
  const [receivedKey, setReceivedKey] = useState(0);
  const onReceivedChanged = useCallback(() => setReceivedKey((key) => key + 1), []);
  const onSaved = useCallback(() => {
    reload();
    onReceivedChanged();
  }, [reload, onReceivedChanged]);
  const onVerify = useCallback((row) => editor.current.receivedItem(row), []);

  useEffect(() => {
    let current = true;
    paginationReceivedInvoicesAPI({ rows: 1 })
      .then(({ data }) => current && setPendingInvoices(data.stateCounts?.PENDING ?? 0))
      .catch(() => current && setPendingInvoices(0));
    return () => {
      current = false;
    };
  }, [receivedKey]);

  const tabs = useMemo(() => [{ value: RECEIVED, label: 'Por verificar', count: pendingInvoices }, ...STATE_TABS], [pendingInvoices]);
  const onTabChange = (value) => {
    setParams(value === RECEIVED ? { tab: RECEIVED_PARAM } : {}, { replace: true });
    if (value !== RECEIVED) setState(value);
  };
  const [facets, setFacets] = useState({});
  const facetParams = JSON.stringify(listFilters);

  useEffect(() => {
    if (list.loading) return undefined;
    let current = true;
    getPurchaseFilterOptionsAPI(JSON.parse(facetParams))
      .then(({ data }) => current && setFacets(data))
      .catch((err) => current && showError(apiErrorMessage(err, 'No se pudieron cargar las opciones de los filtros.')));
    return () => {
      current = false;
    };
  }, [facetParams, list.loading]);

  const fields = useMemo(
    () =>
      FILTER_FIELDS.map((field) =>
        field.facet
          ? { ...field, options: (facets[field.key] ?? []).map((o) => ({ value: o.value, label: `${o.label} (${o.count})` })) }
          : field
      ),
    [facets]
  );

  const canCreate = canDo('purchasing.purchases.create');
  const canDelete = canDo('purchasing.purchases.delete');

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
        label: 'Eliminar borrador',
        icon: <DeleteIcon fontSize="small" />,
        tone: 'danger',
        hidden: !canDelete || !row.allowedActions.includes('delete'),
        confirm: (r) => ({ title: `¿Eliminar el borrador ${r.number}?`, message: 'La acción queda registrada.', confirmText: 'Eliminar' }),
        onClick: async () => {
          try {
            showSuccess((await deletePurchaseAPI(row.purId)).data.message);
            reload();
          } catch (err) {
            showError(apiErrorMessage(err, 'No se pudo eliminar el borrador.'));
          }
        }
      }
    ],
    [canCreate, canDelete, reload]
  );

  const exportParams = useMemo(
    () => ({ ...listFilters, sortField: list.sort.field, sortOrder: list.sort.order }),
    [listFilters, list.sort]
  );
  const hasFilters = filters.activeCount > 0 || state !== null;

  const newButton = canCreate && (
    <Button variant="contained" startIcon={<AddIcon />} onClick={() => editor.current.newItem()}>
      Registrar compra
    </Button>
  );

  return (
    <MainCard
      icon={ShoppingCartIcon}
      title="Compras"
      description="Facturas de los proveedores con lo recibido. Al confirmar, la mercancía entra al inventario."
      hideTitleOnMobile
      actions={
        <Stack direction="row" spacing={1}>
          {canDo('purchasing.purchases.export') && !showReceived && (
            <ExportButton
              request={exportPurchasesAPI}
              params={exportParams}
              disabled={list.loading || list.total === 0}
              fileName="compras"
            />
          )}
          {newButton}
        </Stack>
      }
    >
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { md: 'center' }, mb: 1 }}
      >
        {!showReceived && <FilterButton fields={fields} filters={filters} />}
        <Box sx={{ minWidth: 0 }}>
          <StatusTabs value={showReceived ? RECEIVED : state} onChange={onTabChange} counts={list.response.stateCounts ?? {}} tabs={tabs} />
        </Box>
      </Stack>
      {showReceived ? (
        <ReceivedInvoicesTab refreshKey={receivedKey} onVerify={onVerify} onChanged={onReceivedChanged} />
      ) : (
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
          renderExpanded={renderLines}
          expandLabel={linesLabel}
          emptyMessage={hasFilters ? 'Ninguna compra coincide con los filtros.' : 'Todavía no hay compras.'}
          emptyAction={!hasFilters && newButton}
        />
      )}
      <PurchaseDialog ref={editor} onSaved={onSaved} />
      <PurchaseDetailDialog ref={detail} onChanged={onSaved} onEdit={(row) => editor.current.editItem(row)} />
    </MainCard>
  );
}
