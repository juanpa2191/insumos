// Proveedores (docs/specs/SPEC_PROVEEDORES.md): MasterPage con diálogo propio y exportación a Excel y
// PDF (DEC-027). El filtro de departamento se arma con el selector del servidor.
import { useEffect, useMemo, useState } from 'react';
import { Stack, Typography } from '@mui/material';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import { exportSuppliersAPI, suppliersApi } from 'api/requests/suppliersApi';
import { getDepartmentsAPI } from 'api/requests/referencesApi';
import MasterPage from 'ui-component/extended/MasterPage';
import { apiErrorMessage, showError } from 'services/ToastService';
import SupplierDialog from './components/SupplierDialog';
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
  { field: 'city', headerName: 'Municipio', render: (row) => row.cityText ?? '—' },
  { field: 'phone', headerName: 'Teléfono', render: (row) => row.phone ?? '—' },
  { field: 'email', headerName: 'Correo', render: (row) => row.email ?? '—' }
];

const rowLabel = (row) => `${row.documentText} · ${row.businessName}`;

export default function SupplierPage() {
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
      title="Proveedores"
      description="Empresas y personas a las que se les compra."
      icon={LocalShippingIcon}
      label="proveedor"
      plural="proveedores"
      api={suppliersApi}
      permissionBase="partners.suppliers"
      columns={COLUMNS}
      filterFields={filterFields}
      rowLabel={rowLabel}
      dialog={SupplierDialog}
      exportRequest={exportSuppliersAPI}
      exportFileName="proveedores"
    />
  );
}
