// Diálogo de cliente (docs/specs/SPEC_CLIENTES.md). Misma interfaz que MasterDialog (newItem /
// editItem) para usarse en MasterPage. Tres secciones:
// - Identificación: el tipo de documento decide si hay dígito de verificación (se muestra en vivo) y si
//   se puede elegir persona jurídica;
// - Contacto: teléfono, correo y el solicitante del servicio que imprime la cuenta de cobro;
// - Direcciones de entrega: lista editable; cada una en un municipio que se elige después del
//   departamento; una es la principal.
// Las reglas las vuelve a aplicar el servidor (customersTerms.js), y el dígito que se guarda es el suyo.
import PropTypes from 'prop-types';
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm, useWatch } from 'react-hook-form';
import {
  Autocomplete,
  Button,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Radio,
  Stack,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { customersApi, getDepartmentsAPI, getDocumentTypesAPI, getMunicipalitiesAPI } from 'api/requests/customersApi';
import BaseDialog from 'ui-component/extended/BaseDialog';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import { PERSON_TYPE_OPTIONS, previewCheckDigit } from '../customerOptions';

const MAX_ADDRESSES = 30;
/** Forma básica de un correo (una @, sin espacios, dominio con punto); la validación final es del servidor. */
const isEmail = (value) => {
  const parts = value.split('@');
  return parts.length === 2 && parts[0].length > 0 && !/\s/.test(value) && parts[1].includes('.') && !parts[1].startsWith('.') && !parts[1].endsWith('.');
};

const EMPTY_ADDRESS = { cadId: null, name: 'PRINCIPAL', address: '', depId: '', munId: null, phone: '', deliveryNotes: '', isMain: true };

const EMPTY = {
  cusId: 0,
  idtId: 1,
  documentNumber: '',
  personType: 'LEGAL',
  businessName: '',
  tradeName: '',
  phone: '',
  email: '',
  contactName: '',
  contactPhone: '',
  notes: '',
  addresses: [EMPTY_ADDRESS]
};

const text = (value) => (value ?? '').trim();
const orNull = (value) => text(value) || null;

/** Del formulario al cuerpo de save_customer. */
const toPayload = (values) => ({
  cusId: values.cusId || 0,
  idtId: Number(values.idtId),
  documentNumber: text(values.documentNumber),
  personType: values.personType,
  businessName: text(values.businessName),
  tradeName: orNull(values.tradeName),
  phone: orNull(values.phone),
  email: orNull(values.email),
  contactName: orNull(values.contactName),
  contactPhone: orNull(values.contactPhone),
  notes: orNull(values.notes),
  addresses: values.addresses.map((a) => ({
    cadId: a.cadId || null,
    name: text(a.name),
    address: text(a.address),
    munId: Number(a.munId),
    phone: orNull(a.phone),
    deliveryNotes: orNull(a.deliveryNotes),
    isMain: Boolean(a.isMain)
  }))
});

/** Del detalle del servidor al formulario. */
const toForm = (data) => ({
  ...EMPTY,
  ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, data[key] ?? EMPTY[key]])),
  addresses: data.addresses.map((a) => ({
    cadId: a.cadId,
    name: a.name,
    address: a.address,
    depId: a.depId ?? '',
    munId: a.munId,
    phone: a.phone ?? '',
    deliveryNotes: a.deliveryNotes ?? '',
    isMain: a.isMain
  }))
});

function TextInput({ name, label, rules, required = false, grid = { xs: 12, sm: 6 }, ...props }) {
  return (
    <Grid size={grid}>
      <Controller
        name={name}
        rules={rules}
        render={({ field, fieldState }) => (
          <TextField
            {...field}
            {...props}
            value={field.value ?? ''}
            fullWidth
            label={label}
            required={required}
            error={Boolean(fieldState.error)}
            helperText={fieldState.error?.message ?? props.helperText}
          />
        )}
      />
    </Grid>
  );
}

TextInput.propTypes = {
  name: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  rules: PropTypes.object,
  required: PropTypes.bool,
  grid: PropTypes.object,
  helperText: PropTypes.node
};

function Section({ title }) {
  return (
    <Grid size={{ xs: 12 }}>
      <Divider sx={{ mb: 1 }} />
      <Typography variant="subtitle1">{title}</Typography>
    </Grid>
  );
}

Section.propTypes = { title: PropTypes.string.isRequired };

const maxLength = (value) => ({ value, message: `Máximo ${value} caracteres.` });

/** Una dirección de entrega: sede, dirección, departamento → municipio, teléfono e indicaciones. */
function AddressRow({ index, departments, municipalitiesOf, loadMunicipalities, onMain, onRemove, canRemove }) {
  const depId = useWatch({ name: `addresses.${index}.depId` });
  const options = municipalitiesOf(depId);

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12 }}>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Controller
              name={`addresses.${index}.isMain`}
              render={({ field }) => (
                <FormControlLabel control={<Radio checked={Boolean(field.value)} onChange={() => onMain(index)} />} label="Principal" />
              )}
            />
            <Tooltip title={canRemove ? 'Quitar dirección' : 'El cliente necesita al menos una dirección'}>
              <span>
                <IconButton aria-label="Quitar dirección" onClick={() => onRemove(index)} disabled={!canRemove}>
                  <DeleteIcon />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        </Grid>
        <TextInput
          name={`addresses.${index}.name`}
          label="Sede"
          required
          grid={{ xs: 12, sm: 4 }}
          rules={{ required: 'El nombre de la sede es requerido.', maxLength: maxLength(80) }}
        />
        <TextInput
          name={`addresses.${index}.address`}
          label="Dirección"
          required
          grid={{ xs: 12, sm: 8 }}
          rules={{ required: 'La dirección es requerida.', maxLength: maxLength(200) }}
        />
        <Grid size={{ xs: 12, sm: 6 }}>
          <Controller
            name={`addresses.${index}.depId`}
            rules={{ required: 'El departamento es requerido.' }}
            render={({ field, fieldState }) => (
              <Autocomplete
                options={departments}
                value={departments.find((d) => d.value === Number(field.value)) ?? null}
                onChange={(_e, option) => {
                  field.onChange(option?.value ?? '');
                  loadMunicipalities(option?.value);
                }}
                isOptionEqualToValue={(option, value) => option.value === value.value}
                renderInput={(params) => (
                  <TextField {...params} label="Departamento" required error={Boolean(fieldState.error)} helperText={fieldState.error?.message} />
                )}
              />
            )}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6 }}>
          <Controller
            name={`addresses.${index}.munId`}
            rules={{ required: 'El municipio es requerido.' }}
            render={({ field, fieldState }) => (
              <Autocomplete
                options={options}
                disabled={!depId}
                value={options.find((m) => m.value === Number(field.value)) ?? null}
                onChange={(_e, option) => field.onChange(option?.value ?? null)}
                isOptionEqualToValue={(option, value) => option.value === value.value}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Municipio"
                    required
                    error={Boolean(fieldState.error)}
                    helperText={fieldState.error?.message ?? (depId ? undefined : 'Elige primero el departamento.')}
                  />
                )}
              />
            )}
          />
        </Grid>
        <TextInput name={`addresses.${index}.phone`} label="Teléfono de la sede" grid={{ xs: 12, sm: 4 }} rules={{ maxLength: maxLength(30) }} />
        <TextInput
          name={`addresses.${index}.deliveryNotes`}
          label="Indicaciones de entrega"
          grid={{ xs: 12, sm: 8 }}
          rules={{ maxLength: maxLength(300) }}
          helperText="Horario, a quién preguntar, portería."
        />
      </Grid>
    </Paper>
  );
}

AddressRow.propTypes = {
  index: PropTypes.number.isRequired,
  departments: PropTypes.array.isRequired,
  municipalitiesOf: PropTypes.func.isRequired,
  loadMunicipalities: PropTypes.func.isRequired,
  onMain: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  canRemove: PropTypes.bool.isRequired
};

const CustomerDialog = forwardRef(function CustomerDialog({ onSaved }, ref) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [types, setTypes] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [municipalities, setMunicipalities] = useState({});
  const idempotencyKey = useRef(null);
  const methods = useForm({ defaultValues: EMPTY });
  const { control, setValue, watch } = methods;
  const addresses = useFieldArray({ control, name: 'addresses', keyName: 'key' });

  const [cusId, idtId, documentNumber] = watch(['cusId', 'idtId', 'documentNumber']);
  const type = useMemo(() => types.find((t) => t.idtId === Number(idtId)), [types, idtId]);
  const digit = type?.usesCheckDigit ? previewCheckDigit(documentNumber) : null;

  const municipalitiesOf = useCallback((depId) => municipalities[Number(depId)] ?? [], [municipalities]);

  /** Municipios de un departamento, una sola vez por apertura del diálogo. */
  const loadMunicipalities = useCallback(
    async (depId) => {
      if (!depId || municipalities[depId]) return;
      try {
        const { data } = await getMunicipalitiesAPI(depId);
        setMunicipalities((current) => ({ ...current, [depId]: data }));
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudieron cargar los municipios.'));
      }
    },
    [municipalities]
  );

  /** Tipos y departamentos, y los municipios de los departamentos que ya usa el cliente. */
  const loadOptions = async (depIds = []) => {
    const [typesResponse, departmentsResponse, ...municipalityResponses] = await Promise.all([
      getDocumentTypesAPI(),
      getDepartmentsAPI(),
      ...depIds.map((depId) => getMunicipalitiesAPI(depId))
    ]);
    setTypes(typesResponse.data);
    setDepartments(departmentsResponse.data);
    setMunicipalities(Object.fromEntries(depIds.map((depId, i) => [depId, municipalityResponses[i].data])));
  };

  useImperativeHandle(ref, () => ({
    async newItem() {
      idempotencyKey.current = newIdempotencyKey();
      methods.reset(EMPTY);
      setOpen(true);
      setLoading(true);
      try {
        await loadOptions();
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudieron cargar los catálogos.'));
        setOpen(false);
      } finally {
        setLoading(false);
      }
    },
    async editItem(row) {
      idempotencyKey.current = null;
      methods.reset({ ...EMPTY, cusId: row.cusId });
      setOpen(true);
      setLoading(true);
      try {
        const { data } = await customersApi.get(row.cusId);
        await loadOptions([...new Set(data.addresses.map((a) => a.depId).filter(Boolean))]);
        methods.reset(toForm(data));
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudo cargar el cliente.'));
        setOpen(false);
      } finally {
        setLoading(false);
      }
    }
  }));

  /** Un tipo sin persona jurídica (cédula, pasaporte) deja la persona en natural. */
  const onTypeChange = (value) => {
    setValue('idtId', value);
    const next = types.find((t) => t.idtId === Number(value));
    if (next && !next.allowsLegalPerson) setValue('personType', 'NATURAL');
  };

  const setMain = (index) => {
    methods.getValues('addresses').forEach((_a, i) => setValue(`addresses.${i}.isMain`, i === index, { shouldDirty: true }));
  };

  const removeAddress = (index) => {
    const wasMain = methods.getValues(`addresses.${index}.isMain`);
    addresses.remove(index);
    if (wasMain) setValue('addresses.0.isMain', true, { shouldDirty: true });
  };

  const onSubmit = methods.handleSubmit(async (values) => {
    try {
      // La misma clave en cada intento de este formulario, también tras corregir un error.
      const { data } = await customersApi.save(toPayload(values), idempotencyKey.current);
      showSuccess(data.message);
      setOpen(false);
      onSaved();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo guardar el cliente.'));
    }
  });

  return (
    <BaseDialog
      open={open}
      title={cusId ? 'Editar cliente' : 'Nuevo cliente'}
      onClose={() => setOpen(false)}
      onSubmit={onSubmit}
      loading={loading}
      saving={methods.formState.isSubmitting}
      maxWidth="md"
      fullScreenOnMobile
    >
      <FormProvider {...methods}>
        <Grid container spacing={2}>
          <Section title="Identificación" />
          <Grid size={{ xs: 12, sm: 4 }}>
            <Controller
              name="idtId"
              rules={{ required: 'El tipo de documento es requerido.' }}
              render={({ field, fieldState }) => (
                <TextField
                  {...field}
                  value={field.value ?? ''}
                  onChange={(e) => onTypeChange(e.target.value)}
                  select
                  fullWidth
                  required
                  label="Tipo de documento"
                  error={Boolean(fieldState.error)}
                  helperText={fieldState.error?.message}
                >
                  {types.map((t) => (
                    <MenuItem key={t.idtId} value={t.idtId}>
                      {t.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          </Grid>
          <TextInput
            name="documentNumber"
            label="Número"
            required
            grid={{ xs: 12, sm: 4 }}
            rules={{
              required: 'El número de documento es requerido.',
              maxLength: maxLength(20),
              validate: (value) => {
                const clean = String(value ?? '').replace(/[\s.-]/g, '');
                if (type?.numericOnly) return /^\d+$/.test(clean) || 'Solo dígitos.';
                return /^[A-Za-z0-9]+$/.test(clean) || 'Solo letras y números.';
              }
            }}
            helperText={type?.usesCheckDigit ? 'Sin el dígito de verificación: lo calcula el sistema.' : undefined}
            slotProps={
              type?.usesCheckDigit
                ? { input: { endAdornment: <InputAdornment position="end">{`DV ${digit ?? '–'}`}</InputAdornment> } }
                : undefined
            }
          />
          <Grid size={{ xs: 12, sm: 4 }}>
            <Controller
              name="personType"
              render={({ field }) => (
                <TextField
                  {...field}
                  select
                  fullWidth
                  required
                  label="Tipo de persona"
                  disabled={!type?.allowsLegalPerson}
                  helperText={type && !type.allowsLegalPerson ? 'Con este documento es persona natural.' : undefined}
                >
                  {PERSON_TYPE_OPTIONS.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          </Grid>
          <TextInput
            name="businessName"
            label="Razón social o nombre completo"
            required
            rules={{ required: 'La razón social es requerida.', maxLength: maxLength(150) }}
            helperText="Es lo que imprime la cuenta de cobro. Se guarda en mayúsculas."
          />
          <TextInput name="tradeName" label="Nombre comercial" rules={{ maxLength: maxLength(150) }} />

          <Section title="Contacto" />
          <TextInput name="phone" label="Teléfono" grid={{ xs: 12, sm: 4 }} rules={{ maxLength: maxLength(30) }} />
          <TextInput
            name="email"
            label="Correo"
            type="email"
            grid={{ xs: 12, sm: 8 }}
            rules={{ maxLength: maxLength(120), validate: (value) => !text(value) || isEmail(text(value)) || 'Correo inválido.' }}
            helperText="Para enviar la cuenta de cobro. Será obligatorio con la factura electrónica."
          />
          <TextInput
            name="contactName"
            label="Solicitante del servicio"
            grid={{ xs: 12, sm: 8 }}
            rules={{ maxLength: maxLength(120) }}
            helperText="La persona a la que va dirigida la cuenta de cobro."
          />
          <TextInput name="contactPhone" label="Celular del solicitante" grid={{ xs: 12, sm: 4 }} rules={{ maxLength: maxLength(30) }} />
          <TextInput name="notes" label="Observaciones" grid={{ xs: 12 }} multiline minRows={2} rules={{ maxLength: maxLength(500) }} />

          <Section title="Direcciones de entrega" />
          {addresses.fields.map((item, index) => (
            <Grid key={item.key} size={{ xs: 12 }}>
              <AddressRow
                index={index}
                departments={departments}
                municipalitiesOf={municipalitiesOf}
                loadMunicipalities={loadMunicipalities}
                onMain={setMain}
                onRemove={removeAddress}
                canRemove={addresses.fields.length > 1}
              />
            </Grid>
          ))}
          <Grid size={{ xs: 12 }}>
            <Button
              startIcon={<AddIcon />}
              onClick={() => addresses.append({ ...EMPTY_ADDRESS, name: '', isMain: false })}
              disabled={addresses.fields.length >= MAX_ADDRESSES}
            >
              Agregar dirección
            </Button>
          </Grid>
        </Grid>
      </FormProvider>
    </BaseDialog>
  );
});

CustomerDialog.propTypes = { onSaved: PropTypes.func.isRequired };

export default CustomerDialog;
