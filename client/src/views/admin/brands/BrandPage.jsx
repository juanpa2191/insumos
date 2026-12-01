// Marcas: catálogo del patrón maestro (DEC-021). Constantes fuera del componente (FRONTEND_STANDARD, regla 13).
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import { brandsApi } from 'api/requests/brandsApi';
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

export default function BrandPage() {
  return (
    <MasterPage
      title="Marcas"
      description="Marcas o nombres comerciales de los productos."
      icon={LocalOfferIcon}
      label="marca"
      plural="marcas"
      feminine={true}
      api={brandsApi}
      permissionBase="admin.brands"
      columns={COLUMNS}
      filterFields={FILTER_FIELDS}
      formFields={FORM_FIELDS}
      rowLabel={rowLabel}
    />
  );
}
