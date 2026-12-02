// Diálogo de cliente (docs/specs/SPEC_CLIENTES.md). Misma interfaz que MasterDialog (newItem /
// editItem) para usarse en MasterPage; también se abre desde la venta para crear un cliente sin salir de
// ella (`newItem({ businessName })` y `onCreated(cusId)`). Tres secciones:
// - Identificación: el tipo de documento decide si hay dígito de verificación (se muestra en vivo) y si
//   se puede elegir persona jurídica;
// - Contacto: teléfono, correo y el solicitante del servicio que imprime la cuenta de cobro;
// - Direcciones de entrega: lista editable; cada una en un municipio que se elige después del
//   departamento; una es la principal.
// Las reglas las vuelve a aplicar el servidor (customersTerms.js), y el dígito que se guarda es el suyo.
import PropTypes from 'prop-types';
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm } from 'react-hook-form';
import {
  Button,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Radio,
  Stack,
  TextField,
  Tooltip
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { customersApi } from 'api/requests/customersApi';
import { getDepartmentsAPI, getDocumentTypesAPI } from 'api/requests/referencesApi';
import BaseDialog from 'ui-component/extended/BaseDialog';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import { isEmail, maxLength, PERSON_TYPE_OPTIONS, previewCheckDigit } from '../../partnerOptions';
import MunicipalityFields from '../../components/MunicipalityFields';
import { Section, TextInput } from '../../components/FormFields';
import useMunicipalities from '../../components/useMunicipalities';

const MAX_ADDRESSES = 30;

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


/** Una dirección de entrega: sede, dirección, departamento → municipio, teléfono e indicaciones. */
function AddressRow({ index, departments, municipalities, onMain, onRemove, canRemove }) {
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
        <MunicipalityFields prefix={`addresses.${index}.`} departments={departments} municipalities={municipalities} />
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
  municipalities: PropTypes.object.isRequired,
  onMain: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  canRemove: PropTypes.bool.isRequired
};

const CustomerDialog = forwardRef(function CustomerDialog({ onSaved, onCreated }, ref) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [types, setTypes] = useState([]);
  const [departments, setDepartments] = useState([]);
  const municipalities = useMunicipalities();
  const idempotencyKey = useRef(null);
  const methods = useForm({ defaultValues: EMPTY });
  const { control, setValue, watch } = methods;
  const addresses = useFieldArray({ control, name: 'addresses', keyName: 'key' });

  const [cusId, idtId, documentNumber] = watch(['cusId', 'idtId', 'documentNumber']);
  const type = useMemo(() => types.find((t) => t.idtId === Number(idtId)), [types, idtId]);
  const digit = type?.usesCheckDigit ? previewCheckDigit(documentNumber) : null;

  /** Tipos y departamentos, y los municipios de los departamentos que ya usa el cliente. */
  const loadOptions = async (depIds = []) => {
    municipalities.reset();
    const [typesResponse, departmentsResponse] = await Promise.all([getDocumentTypesAPI(), getDepartmentsAPI(), municipalities.preload(depIds)]);
    setTypes(typesResponse.data);
    setDepartments(departmentsResponse.data);
  };

  useImperativeHandle(ref, () => ({
    // `initial` precarga lo escrito en el buscador de la venta (razón social o documento).
    async newItem(initial = {}) {
      idempotencyKey.current = newIdempotencyKey();
      methods.reset({ ...EMPTY, ...initial });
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
      onSaved?.();
      if (!values.cusId && data.cusId) onCreated?.(data.cusId);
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
          <Section title="Identificación" first />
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
                municipalities={municipalities}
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

CustomerDialog.propTypes = {
  onSaved: PropTypes.func,
  /** Al crear (no al editar), con el id del cliente nuevo: la venta lo deja elegido. */
  onCreated: PropTypes.func
};

export default CustomerDialog;
