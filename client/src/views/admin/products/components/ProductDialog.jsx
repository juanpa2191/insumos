// Diálogo de producto (docs/specs/SPEC_CATALOGO_PRODUCTOS.md). Misma interfaz que MasterDialog
// (newItem / editItem) para usarse en MasterPage. El tipo se elige primero y decide los campos:
// - medicamento: forma farmacéutica, principios activos y vías;
// - servicio (sin inventario): sin lote, vencimiento, estéril ni cadena de frío;
// - lote y vencimiento se precargan desde el tipo y se pueden cambiar;
// - IVA: la tarifa aparece al marcarlo, con 19 por defecto, editable.
// El tipo no se cambia al editar. Las reglas las vuelve a aplicar el servidor (productsTerms.js).
import PropTypes from 'prop-types';
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm } from 'react-hook-form';
import {
  Alert,
  Button,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { getProductByBarcodeAPI, getProductSuppliersAPI, getProductTypesAPI, productsApi } from 'api/requests/productsApi';
import { categoriesApi } from 'api/requests/categoriesApi';
import { brandsApi } from 'api/requests/brandsApi';
import { laboratoriesApi } from 'api/requests/laboratoriesApi';
import { presentationsApi } from 'api/requests/presentationsApi';
import { pharmaceuticalFormsApi } from 'api/requests/pharmaceuticalFormsApi';
import { administrationRoutesApi } from 'api/requests/administrationRoutesApi';
import BaseDialog from 'ui-component/extended/BaseDialog';
import BarcodeInput from 'ui-component/extended/BarcodeInput';
import { displayBarcode, scanFeedback } from 'utils/barcode';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { USAGE_OPTIONS } from '../productOptions';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';


const DEFAULT_VAT_RATE = '19';
const MONEY = /^\d{1,16}(\.\d{1,2})?$/;
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
// Porcentaje de ganancia de referencia: con signo, entre −99,99 y 999,99 (SPEC_PRECIO_GANANCIA).
const PROFIT_PERCENT = /^(-\d{1,2}(\.\d{1,2})?|\d{1,3}(\.\d{1,2})?)$/;

/** Tarifa en (0, 100], sobre el texto (DEC-024: el cliente no pasa importes ni porcentajes por número). */
const isVatRateInRange = (text) => !/^0*(\.0*)?$/.test(text) && (/^\d{1,2}(\.\d{1,2})?$/.test(text) || /^100(\.0{1,2})?$/.test(text));

const EMPTY = {
  prdId: 0,
  ptyId: '',
  code: '',
  name: '',
  description: '',
  catId: '',
  braId: '',
  labId: '',
  reference: '',
  sanitaryRegistration: '',
  usage: 'HUMAN',
  saleUnitPrsId: '',
  contentQuantity: '',
  contentPrsId: '',
  salePrice: '',
  profitPercent: '',
  hasVat: false,
  vatRate: '',
  tracksLot: true,
  tracksExpiry: true,
  isSterile: false,
  coldChain: false,
  minStock: '',
  phfId: '',
  ingredients: [],
  routeIds: [],
  barcodes: []
};

const MAX_BARCODES = 20;

const NO_OPTIONS = { types: [], categories: [], brands: [], laboratories: [], presentations: [], forms: [], routes: [] };

const toId = (value) => (value === '' || value === null || value === undefined ? null : Number(value));

/** Del formulario al cuerpo de save_product: vacíos a null, ids a número, importes como texto. */
const toPayload = (values, type) => {
  const isMedication = Boolean(type?.isMedication);
  const physical = type?.tracksStock !== false;
  return {
    prdId: values.prdId || 0,
    ptyId: toId(values.ptyId),
    code: values.code.trim(),
    name: values.name.trim(),
    description: values.description.trim() || null,
    catId: toId(values.catId),
    braId: toId(values.braId),
    labId: toId(values.labId),
    reference: values.reference.trim() || null,
    sanitaryRegistration: values.sanitaryRegistration.trim() || null,
    usage: values.usage,
    saleUnitPrsId: toId(values.saleUnitPrsId),
    contentQuantity: toId(values.contentQuantity),
    contentPrsId: toId(values.contentPrsId),
    salePrice: String(values.salePrice).trim(),
    profitPercent: String(values.profitPercent ?? '').trim() || null,
    hasVat: values.hasVat,
    vatRate: values.hasVat ? String(values.vatRate).trim() : null,
    tracksLot: physical && values.tracksLot,
    tracksExpiry: physical && values.tracksLot && values.tracksExpiry,
    isSterile: physical && values.isSterile,
    coldChain: physical && values.coldChain,
    minStock: physical ? toId(values.minStock) : null,
    phfId: isMedication ? toId(values.phfId) : null,
    ingredients: isMedication ? values.ingredients.map((i) => ({ name: i.name.trim(), concentration: i.concentration.trim() || null })) : [],
    routeIds: isMedication ? values.routeIds.map(Number) : [],
    barcodes: values.barcodes
  };
};

/** Del detalle del servidor al formulario. */
const toForm = (data) => ({
  ...EMPTY,
  ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, data[key] ?? EMPTY[key]])),
  vatRate: data.vatRate ?? '',
  salePrice: data.salePrice ?? '',
  profitPercent: data.profitPercent ?? '',
  ingredients: (data.ingredients ?? []).map((i) => ({ name: i.name, concentration: i.concentration ?? '' })),
  routeIds: data.routeIds ?? [],
  barcodes: data.barcodes ?? []
});

/** Opciones de un selector, más las que el producto ya tiene aunque estén inactivas. */
const mergeOptions = (options, extra) => {
  const seen = new Set(options.map((o) => o.value));
  return [...options, ...extra.filter((o) => !seen.has(o.value))];
};

function SelectField({ name, label, options, rules, required = false, disabled = false, optional = false, grid = { xs: 12, sm: 6 } }) {
  return (
    <Grid size={grid}>
      <Controller
        name={name}
        rules={rules}
        render={({ field, fieldState }) => (
          <TextField
            {...field}
            value={field.value ?? ''}
            select
            fullWidth
            label={label}
            required={required}
            disabled={disabled}
            error={Boolean(fieldState.error)}
            helperText={fieldState.error?.message}
          >
            {optional && (
              <MenuItem value="">
                <em>Ninguno</em>
              </MenuItem>
            )}
            {options.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </TextField>
        )}
      />
    </Grid>
  );
}

SelectField.propTypes = {
  name: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  options: PropTypes.array.isRequired,
  rules: PropTypes.object,
  required: PropTypes.bool,
  disabled: PropTypes.bool,
  optional: PropTypes.bool,
  grid: PropTypes.object
};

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

function Flag({ name, label, disabled = false }) {
  return (
    <Controller
      name={name}
      render={({ field }) => (
        <FormControlLabel
          control={<Checkbox checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} disabled={disabled} />}
          label={label}
        />
      )}
    />
  );
}

Flag.propTypes = { name: PropTypes.string.isRequired, label: PropTypes.string.isRequired, disabled: PropTypes.bool };

function Section({ title }) {
  return (
    <Grid size={{ xs: 12 }}>
      <Divider sx={{ mb: 1 }} />
      <Typography variant="subtitle1">{title}</Typography>
    </Grid>
  );
}

Section.propTypes = { title: PropTypes.string.isRequired };

const ProductDialog = forwardRef(function ProductDialog({ onSaved }, ref) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState(NO_OPTIONS);
  const [suppliers, setSuppliers] = useState([]);
  const [scanning, setScanning] = useState(false);
  const idempotencyKey = useRef(null);
  const methods = useForm({ defaultValues: EMPTY });
  const { control, setValue, watch } = methods;
  const ingredients = useFieldArray({ control, name: 'ingredients' });

  const [prdId, ptyId, hasVat, tracksLot, barcodes] = watch(['prdId', 'ptyId', 'hasVat', 'tracksLot', 'barcodes']);
  const type = useMemo(() => options.types.find((t) => t.ptyId === Number(ptyId)), [options.types, ptyId]);
  const isMedication = Boolean(type?.isMedication);
  const physical = type?.tracksStock !== false;

  /** Selectores: solo activos, más los valores actuales del producto (DEC-018). */
  const loadOptions = async (current = {}) => {
    const select = (api, includeId) => api.select(includeId || undefined).then((r) => r.data);
    const [types, categories, brands, laboratories, presentations, forms, routes, contentPresentations] = await Promise.all([
      getProductTypesAPI().then((r) => r.data),
      select(categoriesApi, current.catId),
      select(brandsApi, current.braId),
      select(laboratoriesApi, current.labId),
      select(presentationsApi, current.saleUnitPrsId),
      select(pharmaceuticalFormsApi, current.phfId),
      select(administrationRoutesApi),
      current.contentPrsId ? select(presentationsApi, current.contentPrsId) : Promise.resolve([])
    ]);
    const keptRoutes = (current.routeIds ?? []).map((id, i) => ({ value: id, label: current.routeNames?.[i] ?? `#${id}` }));
    setOptions({
      types,
      categories,
      brands,
      laboratories,
      presentations: mergeOptions(presentations, contentPresentations),
      forms,
      routes: mergeOptions(routes, keptRoutes)
    });
  };

  useImperativeHandle(ref, () => ({
    async newItem() {
      idempotencyKey.current = newIdempotencyKey();
      methods.reset(EMPTY);
      setSuppliers([]);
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
      methods.reset({ ...EMPTY, prdId: row.prdId });
      setSuppliers([]);
      setOpen(true);
      setLoading(true);
      try {
        const [{ data }, supplierList] = await Promise.all([
          productsApi.get(row.prdId),
          getProductSuppliersAPI(row.prdId).then((r) => r.data).catch(() => [])
        ]);
        await loadOptions(data);
        setSuppliers(supplierList);
        methods.reset(toForm(data));
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudo cargar el producto.'));
        setOpen(false);
      } finally {
        setLoading(false);
      }
    }
  }));

  /** Al elegir el tipo (solo al crear): precarga lote y vencimiento, y limpia lo que no aplica. */
  const onTypeChange = (value) => {
    const next = options.types.find((t) => t.ptyId === Number(value));
    setValue('ptyId', value);
    if (!next) return;
    setValue('tracksLot', next.defaultTracksLot);
    setValue('tracksExpiry', next.defaultTracksExpiry);
    if (!next.tracksStock) {
      setValue('isSterile', false);
      setValue('coldChain', false);
      setValue('minStock', '');
    }
    if (next.isMedication) {
      if (methods.getValues('ingredients').length === 0) ingredients.append({ name: '', concentration: '' });
    } else {
      setValue('phfId', '');
      setValue('routeIds', []);
      ingredients.replace([]);
    }
  };

  /**
   * Código leído para este producto. El servidor lo interpreta (GTIN-14, GS1) y dice si ya es de
   * otro producto; uno libre se agrega a la lista y se guarda con el producto.
   */
  const onScanBarcode = async (text) => {
    const current = methods.getValues('barcodes');
    if (current.length >= MAX_BARCODES) {
      showError(`Un producto admite hasta ${MAX_BARCODES} códigos de barras.`);
      return;
    }
    setScanning(true);
    let code = null;
    try {
      const { data } = await getProductByBarcodeAPI(text);
      if (data.prdId !== methods.getValues('prdId')) {
        scanFeedback(false);
        showError(`El código ${displayBarcode(data.barcode)} ya es del producto ${data.code}.`);
        return;
      }
      code = data.barcode;
    } catch (err) {
      const found = err?.response?.data?.data;
      if (err?.response?.status === 404 && found?.code) code = found.code;
      else {
        scanFeedback(false);
        showError(apiErrorMessage(err, 'No se pudo leer el código.'));
        return;
      }
    } finally {
      setScanning(false);
    }
    if (current.includes(code)) {
      scanFeedback(true);
      return;
    }
    scanFeedback(true);
    setValue('barcodes', [...current, code], { shouldDirty: true });
  };

  const onSubmit = methods.handleSubmit(async (values) => {
    try {
      // La misma clave en cada intento de este formulario, también tras corregir un error.
      const { data } = await productsApi.save(toPayload(values, type), idempotencyKey.current);
      showSuccess(data.message);
      setOpen(false);
      onSaved();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo guardar el producto.'));
    }
  });

  const typeOptions = options.types.map((t) => ({ value: t.ptyId, label: t.name }));

  return (
    <BaseDialog
      open={open}
      title={prdId ? 'Editar producto' : 'Nuevo producto'}
      onClose={() => setOpen(false)}
      onSubmit={onSubmit}
      loading={loading}
      saving={methods.formState.isSubmitting}
      maxWidth="md"
      fullScreenOnMobile
    >
      <FormProvider {...methods}>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <Controller
              name="ptyId"
              rules={{ required: 'El tipo de producto es requerido.' }}
              render={({ field, fieldState }) => (
                <TextField
                  {...field}
                  value={field.value ?? ''}
                  onChange={(e) => onTypeChange(e.target.value)}
                  select
                  fullWidth
                  required
                  label="Tipo de producto"
                  disabled={Boolean(prdId)}
                  error={Boolean(fieldState.error)}
                  helperText={fieldState.error?.message ?? (prdId ? 'El tipo no se cambia después de crear el producto.' : undefined)}
                >
                  {typeOptions.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          </Grid>
          <TextInput
            name="code"
            label="Código"
            required
            rules={{ required: 'El código es requerido.', maxLength: { value: 30, message: 'Máximo 30 caracteres.' } }}
            helperText="Único. Se guarda en mayúsculas."
          />
          <TextInput
            name="name"
            label="Nombre"
            required
            grid={{ xs: 12 }}
            rules={{ required: 'El nombre es requerido.', maxLength: { value: 200, message: 'Máximo 200 caracteres.' } }}
          />
          <TextInput
            name="description"
            label="Descripción"
            grid={{ xs: 12 }}
            multiline
            minRows={2}
            rules={{ maxLength: { value: 1000, message: 'Máximo 1000 caracteres.' } }}
            helperText="Talla, calibre, color, medidas, material, accesorios."
          />

          {type?.usesSerial && (
            <Grid size={{ xs: 12 }}>
              <Alert severity="info">El número de serie de cada equipo se registra al recibir la mercancía. Es opcional.</Alert>
            </Grid>
          )}

          <Section title="Clasificación" />
          <SelectField
            name="catId"
            label="Categoría"
            required
            options={options.categories}
            rules={{ required: 'La categoría es requerida.' }}
          />
          <SelectField name="usage" label="Uso" required options={USAGE_OPTIONS} rules={{ required: 'El uso es requerido.' }} />
          <SelectField name="braId" label="Marca" optional options={options.brands} />
          <SelectField name="labId" label="Laboratorio o fabricante" optional options={options.laboratories} />
          <TextInput name="reference" label="Referencia o modelo" rules={{ maxLength: { value: 100, message: 'Máximo 100 caracteres.' } }} />
          <TextInput
            name="sanitaryRegistration"
            label="Registro sanitario"
            rules={{ maxLength: { value: 100, message: 'Máximo 100 caracteres.' } }}
            helperText="INVIMA, ICA, vital no disponible o «no requiere»."
          />

          <Section title="Venta" />
          <SelectField
            name="saleUnitPrsId"
            label="Unidad de venta"
            required
            options={options.presentations}
            rules={{ required: 'La unidad de venta es requerida.' }}
            grid={{ xs: 12, sm: 4 }}
          />
          <TextInput
            name="contentQuantity"
            label="Contenido (cantidad)"
            type="number"
            grid={{ xs: 6, sm: 4 }}
            rules={{ min: { value: 1, message: 'Debe ser mayor que 0.' } }}
            helperText="Por ejemplo, 100 en «caja x 100»."
          />
          <SelectField name="contentPrsId" label="Contenido (de qué)" optional options={options.presentations} grid={{ xs: 6, sm: 4 }} />
          <TextInput
            name="salePrice"
            label="Precio de venta"
            required
            grid={{ xs: 12, sm: 4 }}
            rules={{
              required: 'El precio es requerido.',
              pattern: { value: MONEY, message: 'Solo números, sin puntos de miles; decimales con punto.' }
            }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start">$</InputAdornment> } }}
            helperText="Por unidad de venta."
          />
          <TextInput
            name="profitPercent"
            label="% de ganancia de referencia"
            grid={{ xs: 12, sm: 4 }}
            rules={{ pattern: { value: PROFIT_PERCENT, message: 'Entre −99,99 y 999,99, con hasta 2 decimales.' } }}
            slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
            helperText="Sobre el costo sin IVA. Lo actualizan la compra y la venta."
          />
          <Grid size={{ xs: 12, sm: 4 }} sx={{ display: 'flex', alignItems: 'center' }}>
            <Controller
              name="hasVat"
              render={({ field }) => (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={Boolean(field.value)}
                      onChange={(e) => {
                        field.onChange(e.target.checked);
                        if (e.target.checked && !methods.getValues('vatRate')) setValue('vatRate', DEFAULT_VAT_RATE);
                      }}
                    />
                  }
                  label="Lleva IVA"
                />
              )}
            />
          </Grid>
          {hasVat && (
            <TextInput
              name="vatRate"
              label="Tarifa de IVA"
              required
              grid={{ xs: 12, sm: 4 }}
              rules={{
                required: 'La tarifa es requerida.',
                pattern: { value: PERCENT, message: 'Número con hasta 2 decimales.' },
                validate: (value) => isVatRateInRange(String(value).trim()) || 'Mayor que 0 y hasta 100.'
              }}
              slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
            />
          )}

          {physical && (
            <>
              <Section title="Control" />
              <Grid size={{ xs: 12 }}>
                <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 2 }}>
                  <Flag name="tracksLot" label="Maneja lote" />
                  <Flag name="tracksExpiry" label="Maneja vencimiento" disabled={!tracksLot} />
                  <Flag name="isSterile" label="Estéril" />
                  <Flag name="coldChain" label="Cadena de frío" />
                </Stack>
              </Grid>
              <TextInput
                name="minStock"
                label="Existencia mínima"
                type="number"
                grid={{ xs: 12, sm: 4 }}
                rules={{
                  min: { value: 0, message: 'No puede ser negativa.' },
                  max: { value: 1000000, message: 'Hasta 1.000.000.' },
                  validate: (value) => value === '' || value === null || Number.isInteger(Number(value)) || 'Debe ser un número entero.'
                }}
                slotProps={{ htmlInput: { min: 0, step: 1, inputMode: 'numeric' } }}
                helperText="Avisa en la campana cuando la existencia llega a este número. Vacío: sin aviso."
              />
            </>
          )}

          {physical && (
            <>
              <Section title="Códigos de barras" />
              <Grid size={{ xs: 12, sm: 6 }}>
                <BarcodeInput
                  onScan={onScanBarcode}
                  busy={scanning}
                  label="Agregar código de barras"
                  helperText="Lee la caja con la pistola o la cámara, o escribe el código y presiona Enter."
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                {barcodes.length === 0 ? (
                  <Typography variant="body2" color="text.secondary" sx={{ pt: { sm: 2 } }}>
                    Sin códigos. Con un código, el producto se encuentra al leerlo en una compra.
                  </Typography>
                ) : (
                  <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, pt: { sm: 1 } }}>
                    {barcodes.map((code) => (
                      <Chip
                        key={code}
                        label={displayBarcode(code)}
                        onDelete={() => setValue('barcodes', barcodes.filter((c) => c !== code), { shouldDirty: true })}
                        sx={{ fontFamily: 'monospace' }}
                      />
                    ))}
                  </Stack>
                )}
              </Grid>
            </>
          )}

          {prdId > 0 && physical && (
            <>
              <Section title="Proveedores" />
              <Grid size={{ xs: 12 }}>
                {suppliers.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    Todavía no se le ha comprado a ningún proveedor. El costo aparece al confirmar una compra.
                  </Typography>
                ) : (
                  <Stack spacing={1}>
                    {suppliers.map((s) => (
                      <Stack
                        key={s.supId}
                        direction={{ xs: 'column', sm: 'row' }}
                        sx={{ justifyContent: 'space-between', gap: 0.5, p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}
                      >
                        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                          {s.supplierName}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {fMoneyText(s.lastUnitCost)} + IVA {fPercentText(s.lastVatRate)} · {fDateOnly(s.lastInvoiceDate)}
                        </Typography>
                      </Stack>
                    ))}
                  </Stack>
                )}
              </Grid>
            </>
          )}

          {isMedication && (
            <>
              <Section title="Datos del medicamento" />
              <SelectField
                name="phfId"
                label="Forma farmacéutica"
                required
                options={options.forms}
                rules={{ required: 'La forma farmacéutica es requerida.' }}
              />
              <Grid size={{ xs: 12, sm: 6 }}>
                <Controller
                  name="routeIds"
                  rules={{ validate: (value) => value.length > 0 || 'Elige al menos una vía.' }}
                  render={({ field, fieldState }) => (
                    <TextField
                      {...field}
                      select
                      fullWidth
                      required
                      label="Vías de administración"
                      error={Boolean(fieldState.error)}
                      helperText={fieldState.error?.message}
                      slotProps={{
                        select: {
                          multiple: true,
                          renderValue: (selected) =>
                            options.routes
                              .filter((o) => selected.includes(o.value))
                              .map((o) => o.label)
                              .join(', ')
                        }
                      }}
                    >
                      {options.routes.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          <Checkbox checked={field.value.includes(option.value)} size="small" />
                          <ListItemText primary={option.label} />
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <Typography variant="body2" color="text.secondary">
                  Principios activos
                </Typography>
              </Grid>
              {ingredients.fields.map((item, index) => (
                <Grid key={item.id} size={{ xs: 12 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                    <Controller
                      name={`ingredients.${index}.name`}
                      rules={{ required: 'El principio activo es requerido.', maxLength: { value: 150, message: 'Máximo 150 caracteres.' } }}
                      render={({ field, fieldState }) => (
                        <TextField
                          {...field}
                          fullWidth
                          required
                          label="Principio activo"
                          error={Boolean(fieldState.error)}
                          helperText={fieldState.error?.message}
                        />
                      )}
                    />
                    <Controller
                      name={`ingredients.${index}.concentration`}
                      rules={{ maxLength: { value: 100, message: 'Máximo 100 caracteres.' } }}
                      render={({ field, fieldState }) => (
                        <TextField
                          {...field}
                          fullWidth
                          label="Concentración"
                          placeholder="500 MG/5 ML"
                          error={Boolean(fieldState.error)}
                          helperText={fieldState.error?.message}
                        />
                      )}
                    />
                    <IconButton
                      aria-label="Quitar principio activo"
                      onClick={() => ingredients.remove(index)}
                      disabled={ingredients.fields.length === 1}
                      sx={{ mt: 1 }}
                    >
                      <DeleteIcon />
                    </IconButton>
                  </Stack>
                </Grid>
              ))}
              <Grid size={{ xs: 12 }}>
                <Button
                  startIcon={<AddIcon />}
                  onClick={() => ingredients.append({ name: '', concentration: '' })}
                  disabled={ingredients.fields.length >= 20}
                >
                  Agregar principio activo
                </Button>
              </Grid>
            </>
          )}
        </Grid>
      </FormProvider>
    </BaseDialog>
  );
});

ProductDialog.propTypes = { onSaved: PropTypes.func.isRequired };

export default ProductDialog;
