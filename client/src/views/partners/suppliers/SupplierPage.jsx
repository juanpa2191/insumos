// Proveedores (docs/specs/SPEC_PROVEEDORES.md): MasterPage con diálogo propio y exportación a Excel y
// PDF (DEC-027). Departamento, municipio y tipo de persona ofrecen solo los valores que hay en los
// datos con los demás filtros aplicados; cambiar el departamento limpia el municipio (DEC-040).
import { Stack, Typography } from '@mui/material';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import { exportSuppliersAPI, getSupplierFilterOptionsAPI, suppliersApi } from 'api/requests/suppliersApi';
import MasterPage from 'ui-component/extended/MasterPage';
import SupplierDialog from './components/SupplierDialog';

const COLUMNS = [
  {
    field: 'document',
    headerName: 'Documento',
    sortable: true,
    render: (row) => (
      <Stack>
        <Typography variant="body2">{row.documentText}</Typography>
        <Typography variant="caption" color="text.secondary">
          {row.documentTypeKey} · {row.personTypeName}
        </Typography>
      </Stack>
    )
  },
  {
    field: 'businessName',
    headerName: 'Razón social',
    sortable: true,
    mobile: 'title',
    render: (row) => (
      <Stack>
        <Typography variant="body2">{row.businessName}</Typography>
        {row.tradeName && (
          <Typography variant="caption" color="text.secondary">
            {row.tradeName}
          </Typography>
        )}
      </Stack>
    )
  },
  { field: 'city', headerName: 'Municipio', render: (row) => row.cityText ?? '—' },
  { field: 'phone', headerName: 'Teléfono', render: (row) => row.phone ?? '—' },
  { field: 'email', headerName: 'Correo', render: (row) => row.email ?? '—' }
];

const rowLabel = (row) => `${row.documentText} · ${row.businessName}`;

const FILTER_FIELDS = [
  { key: 'document', label: 'Documento', type: 'text' },
  { key: 'name', label: 'Razón social o nombre comercial', type: 'text' },
  { key: 'depId', label: 'Departamento', type: 'select', facet: true, resets: ['munId'] },
  { key: 'munId', label: 'Municipio', type: 'select', facet: true },
  { key: 'personType', label: 'Tipo de persona', type: 'select', facet: true }
];

export default function SupplierPage() {
  return (
    <MasterPage
      title="Proveedores"
      description="Empresas y personas a las que se les compra."
      icon={LocalShippingIcon}
      label="proveedor"
      plural="proveedores"
      api={suppliersApi}
      permissionBase="partners.suppliers"
      columns={COLUMNS}
      filterFields={FILTER_FIELDS}
      filterOptionsRequest={getSupplierFilterOptionsAPI}
      rowLabel={rowLabel}
      dialog={SupplierDialog}
      exportRequest={exportSuppliersAPI}
      exportFileName="proveedores"
    />
  );
}
