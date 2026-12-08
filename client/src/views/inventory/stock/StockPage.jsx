// Existencias (docs/specs/SPEC_COMPRAS.md, "Inventario"): un lote por fila con su cantidad y su
// vencimiento (rojo vencido, ámbar por vencer). Abre con "Con existencia"; los desplegables muestran
// los valores que hay en los datos (DEC-040). Tocar un lote abre su kardex. Solo lectura: las
// existencias cambian con las compras (y después con las ventas).
// Los avisos de la campana abren esta pantalla con filtros en la URL (?expiry=EXPIRING, ?level=LOW&product=35):
// se toman solo los de la lista blanca y la pantalla se vuelve a montar si la URL cambia.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Stack, Tooltip, Typography } from '@mui/material';
import AcUnitIcon from '@mui/icons-material/AcUnit';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import WarehouseIcon from '@mui/icons-material/Warehouse';
import { exportStockAPI, getStockFilterOptionsAPI, paginationStockAPI } from 'api/requests/stockApi';
import useCanDo from 'hooks/useCanDo';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import ExportButton from 'ui-component/extended/ExportButton';
import FilterButton from 'ui-component/extended/FilterButton';
import { fMoneyText } from 'utils/formatMoney';
import { identityText } from 'utils/lotIdentity';
import { apiErrorMessage, showError } from 'services/ToastService';
import ExpiryChip from './components/ExpiryChip';
import KardexDialog from './components/KardexDialog';

const COLUMNS = [
  {
    field: 'product',
    headerName: 'Producto',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {row.productCode} · {row.productName}
        </Typography>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            {row.categoryName}
          </Typography>
          {row.coldChain && (
            <Tooltip title="Cadena de frío">
              <AcUnitIcon fontSize="inherit" color="info" />
            </Tooltip>
          )}
        </Stack>
      </Stack>
    )
  },
  {
    field: 'lotNumber',
    headerName: 'Lote',
    // Con la marca, el laboratorio y el registro del lote (DESGLOSE_LOTE_MARCA_REGISTRO).
    render: (row) => (
      <Stack sx={{ minWidth: 0 }}>
        <Typography variant="body2">{row.lotNumber ?? 'Sin lote'}</Typography>
        {identityText(row) && (
          <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
            {identityText(row)}
          </Typography>
        )}
      </Stack>
    )
  },
  { field: 'expiry', headerName: 'Vencimiento', sortable: true, mobile: 'badge', render: (row) => <ExpiryChip state={row.expiryState} name={row.expiryName} date={row.expiryDate} /> },
  {
    field: 'quantity',
    headerName: 'Cantidad',
    sortable: true,
    align: 'right',
    render: (row) => (
      <Typography variant="body2" sx={{ fontWeight: 600 }} color={row.quantity > 0 ? 'text.primary' : 'text.secondary'}>
        {row.quantity} {row.saleUnitName?.toLowerCase()}
        {row.minStock !== null && row.minStock !== undefined && (
          <Typography component="span" variant="caption" display="block" color={row.level === 'LOW' ? 'error.main' : 'text.secondary'}>
            Total {row.productStock} · mínimo {row.minStock}
          </Typography>
        )}
      </Typography>
    )
  },
  { field: 'lastUnitCost', headerName: 'Último costo', align: 'right', render: (row) => fMoneyText(row.lastUnitCost) }
];

const FILTER_FIELDS = [
  { key: 'product', label: 'Producto, código o código de barras', type: 'text' },
  { key: 'stock', label: 'Existencia', type: 'select', facet: true },
  { key: 'expiry', label: 'Vencimiento', type: 'select', facet: true },
  { key: 'level', label: 'Mínimo', type: 'select', facet: true },
  { key: 'ptyId', label: 'Tipo', type: 'select', facet: true },
  { key: 'catId', label: 'Categoría', type: 'select', facet: true }
];

const URL_FILTERS = ['product', 'stock', 'expiry', 'level'];

function StockList({ initialFilters }) {
  const canDo = useCanDo();
  const kardex = useRef(null);
  const filters = useListFilters(initialFilters);
  const list = useServerList(paginationStockAPI, { filters: filters.applied, defaultSort: 'expiry' });
  const [facets, setFacets] = useState({});
  const facetParams = JSON.stringify(filters.applied);

  useEffect(() => {
    if (list.loading) return undefined;
    let current = true;
    getStockFilterOptionsAPI(JSON.parse(facetParams))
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

  const actions = useCallback(
    (row) => [{ label: 'Movimientos', icon: <ReceiptLongIcon fontSize="small" />, tone: 'info', onClick: () => kardex.current.show(row) }],
    []
  );

  const exportParams = useMemo(() => ({ ...filters.applied, sortField: list.sort.field, sortOrder: list.sort.order }), [filters.applied, list.sort]);
  const units = list.response.units ?? 0;

  return (
    <MainCard
      icon={WarehouseIcon}
      title="Existencias"
      description="Lo que hay en inventario por lote, con su vencimiento."
      hideTitleOnMobile
      actions={
        canDo('inventory.stock.export') && (
          <ExportButton request={exportStockAPI} params={exportParams} disabled={list.loading || list.total === 0} fileName="existencias" />
        )
      }
    >
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', rowGap: 1 }}>
        <FilterButton fields={fields} filters={filters} />
        <Typography variant="body2" color="text.secondary">
          {list.total} {list.total === 1 ? 'lote' : 'lotes'} · {units} {units === 1 ? 'unidad' : 'unidades'}
        </Typography>
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="lotId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        emptyMessage={
          filters.activeCount > 0 ? 'Ningún lote coincide con los filtros.' : 'Todavía no hay existencias. Entran al confirmar una compra.'
        }
      />
      <KardexDialog ref={kardex} />
    </MainCard>
  );
}

StockList.propTypes = { initialFilters: PropTypes.object.isRequired };

export default function StockPage() {
  const [params] = useSearchParams();
  const search = params.toString();
  const initialFilters = useMemo(() => {
    const query = new URLSearchParams(search);
    const fromUrl = Object.fromEntries(URL_FILTERS.map((key) => [key, query.get(key)]).filter(([, value]) => value));
    // Con "Bajo el mínimo" se ven también los lotes agotados: el producto pudo quedar en cero.
    return { stock: fromUrl.level ? '' : 'IN', ...fromUrl };
  }, [search]);
  return <StockList key={search} initialFilters={initialFilters} />;
}
