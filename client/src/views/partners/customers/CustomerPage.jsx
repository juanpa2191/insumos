// Clientes (docs/specs/SPEC_CLIENTES.md): MasterPage con diálogo propio y exportación a Excel y PDF
// (DEC-027). El filtro de departamento se arma con el selector del servidor.
import { useEffect, useMemo, useState } from 'react';
import { Stack, Typography } from '@mui/material';
import StorefrontIcon from '@mui/icons-material/Storefront';
import { customersApi, exportCustomersAPI } from 'api/requests/customersApi';
import { getDepartmentsAPI } from 'api/requests/referencesApi';
import MasterPage from 'ui-component/extended/MasterPage';
import { apiErrorMessage, showError } from 'services/ToastService';
import CustomerDialog from './components/CustomerDialog';
import { PERSON_TYPE_OPTIONS } from '../partnerOptions';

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

export default function CustomerPage() {
  const [departments, setDepartments] = useState([]);

  useEffect(() => {
    getDepartmentsAPI()
      .then((response) => setDepartments(response.data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los filtros.')));
  }, []);

  const filterFields = useMemo(
    () => [
      { key: 'document', label: 'Documento', type: 'text' },
      { key: 'name', label: 'Razón social o nombre comercial', type: 'text' },
      { key: 'depId', label: 'Departamento', type: 'select', options: departments },
      { key: 'personType', label: 'Tipo de persona', type: 'select', options: PERSON_TYPE_OPTIONS }
    ],
    [departments]
  );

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
      filterFields={filterFields}
      rowLabel={rowLabel}
      dialog={CustomerDialog}
      exportRequest={exportCustomersAPI}
      exportFileName="clientes"
    />
  );
}
