// Clientes (docs/specs/SPEC_CLIENTES.md): MasterPage con diálogo propio y exportación a Excel y PDF
// (DEC-027). Departamento, municipio y tipo de persona ofrecen solo los valores que hay en los datos
// con los demás filtros aplicados; cambiar el departamento limpia el municipio (DEC-040).
import { Stack, Typography } from '@mui/material';
import StorefrontIcon from '@mui/icons-material/Storefront';
import { customersApi, exportCustomersAPI, getCustomerFilterOptionsAPI } from 'api/requests/customersApi';
import MasterPage from 'ui-component/extended/MasterPage';
import CustomerDialog from './components/CustomerDialog';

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
  {
    field: 'city',
    headerName: 'Municipio',
    render: (row) => row.mainAddress?.cityText ?? '—'
  },
  { field: 'phone', headerName: 'Teléfono', render: (row) => row.phone ?? '—' },
  {
    field: 'contactName',
    headerName: 'Solicitante',
    render: (row) =>
      row.contactName ? (
        <Stack>
          <Typography variant="body2">{row.contactName}</Typography>
          {row.contactPhone && (
            <Typography variant="caption" color="text.secondary">
              {row.contactPhone}
            </Typography>
          )}
        </Stack>
      ) : (
        '—'
      )
  }
];

const rowLabel = (row) => `${row.documentText} · ${row.businessName}`;

const FILTER_FIELDS = [
  { key: 'document', label: 'Documento', type: 'text' },
  { key: 'name', label: 'Razón social o nombre comercial', type: 'text' },
  { key: 'depId', label: 'Departamento', type: 'select', facet: true, resets: ['munId'] },
  { key: 'munId', label: 'Municipio', type: 'select', facet: true },
  { key: 'personType', label: 'Tipo de persona', type: 'select', facet: true }
];

export default function CustomerPage() {
  return (
    <MasterPage
      title="Clientes"
      description="Empresas y personas a las que se les vende, con sus direcciones de entrega."
      icon={StorefrontIcon}
      label="cliente"
      plural="clientes"
      api={customersApi}
      permissionBase="partners.customers"
      columns={COLUMNS}
      filterFields={FILTER_FIELDS}
      filterOptionsRequest={getCustomerFilterOptionsAPI}
      rowLabel={rowLabel}
      dialog={CustomerDialog}
      exportRequest={exportCustomersAPI}
      exportFileName="clientes"
    />
  );
}
