// Diálogo de proveedor (docs/specs/SPEC_PROVEEDORES.md). Misma interfaz que MasterDialog (newItem /
// editItem) para usarse en MasterPage; también se abre desde la compra para crear un proveedor sin
// salir de ella (`newItem({ businessName })` y `onCreated(supId)`). Dos secciones: identificación (como clientes: el tipo de
// documento decide el dígito de verificación y si se puede elegir persona jurídica) y contacto y
// ubicación (una sola dirección, en un municipio que se elige después del departamento). Las reglas
// las vuelve a aplicar el servidor, y el dígito que se guarda es el suyo.
import PropTypes from 'prop-types';
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { Grid, InputAdornment, MenuItem, TextField } from '@mui/material';
import { suppliersApi } from 'api/requests/suppliersApi';
import { getDepartmentsAPI, getDocumentTypesAPI } from 'api/requests/referencesApi';
import BaseDialog from 'ui-component/extended/BaseDialog';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import { isEmail, maxLength, PERSON_TYPE_OPTIONS, previewCheckDigit } from '../../partnerOptions';
import MunicipalityFields from '../../components/MunicipalityFields';
import useMunicipalities from '../../components/useMunicipalities';
import { Section, TextInput } from '../../components/FormFields';

const EMPTY = {
  supId: 0,
  idtId: 1,
  documentNumber: '',
  personType: 'LEGAL',
  businessName: '',
  tradeName: '',
  phone: '',
  email: '',
  address: '',
  depId: '',
  munId: null
};

const text = (value) => (value ?? '').trim();
const orNull = (value) => text(value) || null;

/** Del formulario al cuerpo de save_supplier (el departamento no se envía: sale del municipio). */
const toPayload = (values) => ({
  supId: values.supId || 0,
  idtId: Number(values.idtId),
  documentNumber: text(values.documentNumber),
  personType: values.personType,
  businessName: text(values.businessName),
  tradeName: orNull(values.tradeName),
  phone: orNull(values.phone),
  email: orNull(values.email),
  address: text(values.address),
  munId: Number(values.munId)
});

/** Del detalle del servidor al formulario. */
const toForm = (data) => ({
  ...EMPTY,
  ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, data[key] ?? EMPTY[key]]))
});

const SupplierDialog = forwardRef(function SupplierDialog({ onSaved, onCreated }, ref) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [types, setTypes] = useState([]);
  const [departments, setDepartments] = useState([]);
  const municipalities = useMunicipalities();
  const idempotencyKey = useRef(null);
  const methods = useForm({ defaultValues: EMPTY });
  const { setValue, watch } = methods;

  const [supId, idtId, documentNumber] = watch(['supId', 'idtId', 'documentNumber']);
  const type = useMemo(() => types.find((t) => t.idtId === Number(idtId)), [types, idtId]);
  const digit = type?.usesCheckDigit ? previewCheckDigit(documentNumber) : null;

  /** Tipos y departamentos, y los municipios del departamento que ya tiene el proveedor. */
  const loadOptions = async (depId) => {
    municipalities.reset();
    const [typesResponse, departmentsResponse] = await Promise.all([
      getDocumentTypesAPI(),
      getDepartmentsAPI(),
      municipalities.preload(depId ? [depId] : [])
    ]);
    setTypes(typesResponse.data);
    setDepartments(departmentsResponse.data);
  };

  useImperativeHandle(ref, () => ({
    /** `initial`: valores que ya se conocen (la razón social que se escribió en el buscador). */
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
      methods.reset({ ...EMPTY, supId: row.supId });
      setOpen(true);
      setLoading(true);
      try {
        const { data } = await suppliersApi.get(row.supId);
        await loadOptions(data.depId);
        methods.reset(toForm(data));
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudo cargar el proveedor.'));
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

  const onSubmit = methods.handleSubmit(async (values) => {
    try {
      // La misma clave en cada intento de este formulario, también tras corregir un error.
      const { data } = await suppliersApi.save(toPayload(values), idempotencyKey.current);
      showSuccess(data.message);
      setOpen(false);
      onSaved?.();
      if (!values.supId && data.supId) onCreated?.(data.supId);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo guardar el proveedor.'));
    }
  });

  return (
    <BaseDialog
      open={open}
      title={supId ? 'Editar proveedor' : 'Nuevo proveedor'}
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
            helperText="Se guarda en mayúsculas."
          />
          <TextInput name="tradeName" label="Nombre comercial" rules={{ maxLength: maxLength(150) }} />

          <Section title="Contacto y ubicación" />
          <TextInput name="phone" label="Teléfono" grid={{ xs: 12, sm: 4 }} rules={{ maxLength: maxLength(30) }} />
          <TextInput
            name="email"
            label="Correo"
            type="email"
            grid={{ xs: 12, sm: 8 }}
            rules={{ maxLength: maxLength(120), validate: (value) => !text(value) || isEmail(text(value)) || 'Correo inválido.' }}
          />
          <TextInput
            name="address"
            label="Dirección"
            required
            grid={{ xs: 12 }}
            rules={{ required: 'La dirección es requerida.', maxLength: maxLength(200) }}
          />
          <MunicipalityFields departments={departments} municipalities={municipalities} />
        </Grid>
      </FormProvider>
    </BaseDialog>
  );
});

SupplierDialog.propTypes = {
  onSaved: PropTypes.func,
  /** Al crear (no al editar), con el id del proveedor nuevo. */
  onCreated: PropTypes.func
};

export default SupplierDialog;
