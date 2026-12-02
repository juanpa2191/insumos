// Productos (docs/specs/SPEC_CATALOGO_PRODUCTOS.md): MasterPage con diálogo propio y exportación a
// Excel y PDF (DEC-027). Tipo, categoría y uso ofrecen solo los valores que tienen productos con los
// demás filtros aplicados (DEC-040).
import { Stack, Tooltip, Typography } from '@mui/material';
import AcUnitIcon from '@mui/icons-material/AcUnit';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import TimelineIcon from '@mui/icons-material/Timeline';
import { useCallback, useRef } from 'react';
import useCanDo from 'hooks/useCanDo';
import PriceHistoryDialog from './components/PriceHistoryDialog';
import { exportProductsAPI, getProductFilterOptionsAPI, productsApi } from 'api/requests/productsApi';
import MasterPage from 'ui-component/extended/MasterPage';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import ProductDialog from './components/ProductDialog';

const COLUMNS = [
  { field: 'code', headerName: 'Código', sortable: true },
  {
    field: 'name',
    headerName: 'Nombre',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2">{row.name}</Typography>
        <Typography variant="caption" color="text.secondary">
          {[row.brandName, row.laboratoryName].filter(Boolean).join(' · ') || row.categoryName}
        </Typography>
      </Stack>
    )
  },
  { field: 'typeName', headerName: 'Tipo' },
  {
    field: 'saleUnitName',
    headerName: 'Unidad de venta',
    render: (row) => (row.contentQuantity ? `${row.saleUnitName} x ${row.contentQuantity} ${row.contentName ?? ''}` : row.saleUnitName)
  },
  {
    field: 'salePrice',
    headerName: 'Precio',
    sortable: true,
    align: 'right',
    render: (row) => (
      <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end', alignItems: 'center' }}>
        {row.coldChain && (
          <Tooltip title="Cadena de frío">
            <AcUnitIcon fontSize="inherit" color="info" />
          </Tooltip>
        )}
        <span>{fMoneyText(row.salePrice)}</span>
        {row.hasVat && (
          <Typography variant="caption" color="text.secondary">
            + IVA {fPercentText(row.vatRate)}
          </Typography>
        )}
      </Stack>
    )
  },
  { field: 'usageName', headerName: 'Uso' }
];

const rowLabel = (row) => `${row.code} · ${row.name}`;

const FILTER_FIELDS = [
  { key: 'code', label: 'Código o código de barras', type: 'text' },
  { key: 'name', label: 'Nombre', type: 'text' },
  { key: 'ptyId', label: 'Tipo', type: 'select', facet: true },
  { key: 'catId', label: 'Categoría', type: 'select', facet: true },
  { key: 'usage', label: 'Uso', type: 'select', facet: true }
];

export default function ProductPage() {
  const canDo = useCanDo();
  const history = useRef(null);
  const canSeeHistory = canDo('admin.products.priceHistory');
  // Historial de precios (SPEC_HISTORIAL_PRECIOS): costo de compra y precio de venta.
  const extraActions = useCallback(
    (row) => [
      {
        label: 'Historial de precios',
        icon: <TimelineIcon fontSize="small" />,
        tone: 'info',
        hidden: !canSeeHistory,
        onClick: () => history.current.show(row.prdId)
      }
    ],
    [canSeeHistory]
  );

  return (
    <>
      <MasterPage
      title="Productos"
      description="Insumos, medicamentos, equipos y servicios que se compran y se venden."
      icon={Inventory2Icon}
      label="producto"
      plural="productos"
      api={productsApi}
      permissionBase="admin.products"
      columns={COLUMNS}
      filterFields={FILTER_FIELDS}
      filterOptionsRequest={getProductFilterOptionsAPI}
      rowLabel={rowLabel}
      dialog={ProductDialog}
      exportRequest={exportProductsAPI}
      exportFileName="productos"
        extraActions={extraActions}
      />
      <PriceHistoryDialog ref={history} />
    </>
  );
}
