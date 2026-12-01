// Productos (docs/specs/SPEC_CATALOGO_PRODUCTOS.md): MasterPage con diálogo propio y exportación a
// Excel y PDF (DEC-027). Los filtros de tipo y categoría se arman con los selectores del servidor.
import { useEffect, useMemo, useState } from 'react';
import { Stack, Tooltip, Typography } from '@mui/material';
import AcUnitIcon from '@mui/icons-material/AcUnit';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import { exportProductsAPI, getProductTypesAPI, productsApi } from 'api/requests/productsApi';
import { categoriesApi } from 'api/requests/categoriesApi';
import MasterPage from 'ui-component/extended/MasterPage';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import { apiErrorMessage, showError } from 'services/ToastService';
import ProductDialog from './components/ProductDialog';
import { USAGE_OPTIONS } from './productOptions';

const COLUMNS = [
  { field: 'code', headerName: 'Código', sortable: true },
  {
    field: 'name',
    headerName: 'Nombre',
    sortable: true,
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

export default function ProductPage() {
  const [types, setTypes] = useState([]);
  const [categories, setCategories] = useState([]);

  useEffect(() => {
    Promise.all([getProductTypesAPI(), categoriesApi.select()])
      .then(([typesResponse, categoriesResponse]) => {
        setTypes(typesResponse.data.map((t) => ({ value: t.ptyId, label: t.name })));
        setCategories(categoriesResponse.data);
      })
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los filtros.')));
  }, []);

  const filterFields = useMemo(
    () => [
      { key: 'code', label: 'Código', type: 'text' },
      { key: 'name', label: 'Nombre', type: 'text' },
      { key: 'ptyId', label: 'Tipo', type: 'select', options: types },
      { key: 'catId', label: 'Categoría', type: 'select', options: categories },
      { key: 'usage', label: 'Uso', type: 'select', options: USAGE_OPTIONS }
    ],
    [types, categories]
  );

  return (
    <MasterPage
      title="Productos"
      description="Insumos, medicamentos, equipos y servicios que se compran y se venden."
      icon={Inventory2Icon}
      label="producto"
      plural="productos"
      api={productsApi}
      permissionBase="admin.products"
      columns={COLUMNS}
      filterFields={filterFields}
      rowLabel={rowLabel}
      dialog={ProductDialog}
      exportRequest={exportProductsAPI}
      exportFileName="productos"
    />
  );
}
