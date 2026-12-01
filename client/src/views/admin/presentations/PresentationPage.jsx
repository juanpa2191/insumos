// Presentaciones: catálogo del patrón maestro (DEC-021). Constantes fuera del componente (FRONTEND_STANDARD, regla 13).
import ViewInArIcon from '@mui/icons-material/ViewInAr';
import { presentationsApi } from 'api/requests/presentationsApi';
import MasterPage from 'ui-component/extended/MasterPage';

const COLUMNS = [
  { field: 'name', headerName: 'Nombre', sortable: true },
  { field: 'description', headerName: 'Descripción', render: (row) => row.description || '—' }
];

const FILTER_FIELDS = [
  { key: 'name', label: 'Nombre', type: 'text' },
  { key: 'description', label: 'Descripción', type: 'text' }
];

const FORM_FIELDS = [
  {
    name: 'name',
    label: 'Nombre',
    helperText: 'Se guarda en mayúsculas.',
    rules: { required: 'El nombre es requerido.', maxLength: { value: 100, message: 'Máximo 100 caracteres.' } }
  },
  { name: 'description', label: 'Descripción', type: 'textarea', rules: { maxLength: { value: 255, message: 'Máximo 255 caracteres.' } } }
];

const rowLabel = (row) => row.name;

export default function PresentationPage() {
  return (
    <MasterPage
      title="Presentaciones"
      description="Unidades de venta y de contenido: caja, frasco, ampolla, vial, par, unidad…"
      icon={ViewInArIcon}
      label="presentación"
      plural="presentaciones"
      feminine={true}
      api={presentationsApi}
      permissionBase="admin.presentations"
      columns={COLUMNS}
      filterFields={FILTER_FIELDS}
      formFields={FORM_FIELDS}
      rowLabel={rowLabel}
    />
  );
}
