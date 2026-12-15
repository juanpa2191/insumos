// Registrar un pago a un proveedor: elegir sus facturas con saldo, cuánto va a cada una y los soportes. El
// total lo suma el servidor (DEC-024). Primero se guarda el pago y después sube cada soporte: si uno falla, el
// pago queda guardado y el soporte se agrega desde su detalle.
import PropTypes from 'prop-types';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import {
  Alert,
  Box,
  Card,
  Checkbox,
  Chip,
  CircularProgress,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import {
  calculateSupplierPaymentAPI,
  getOpenInvoicesAPI,
  getPayableSuppliersAPI,
  saveSupplierPaymentAPI,
  uploadPaymentAttachmentAPI
} from 'api/requests/supplierPaymentsApi';
import BaseDialog from 'ui-component/extended/BaseDialog';
import DateField from 'ui-component/forms/DateField';
import MoneyField from 'ui-component/forms/MoneyField';
import SearchSelect from 'ui-component/forms/SearchSelect';
import TextInput from 'ui-component/forms/TextInput';
import { todayDateOnly } from 'utils/dateValue';
import { fMoneyText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import { fileSizeText, MAX_ATTACHMENTS, METHOD_OPTIONS, MONEY } from '../paymentOptions';
import AttachmentButtons from './AttachmentButtons';

const ZERO = /^0*(\.0*)?$/;
const REQUIRED = { required: 'Este campo es requerido.' };
const AMOUNT_RULES = {
  validate: { positive: (value) => (MONEY.test(String(value ?? '')) && !ZERO.test(String(value))) || 'Escribe un valor mayor que 0.' }
};
const CALCULATE_DELAY_MS = 300;

const emptyValues = () => ({ supId: null, date: todayDateOnly(), method: '', reference: '', notes: '', amounts: {} });
const amountName = (purId) => `amounts.p${purId}`;

const PaymentDialog = forwardRef(function PaymentDialog({ onSaved }, ref) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [suppliers, setSuppliers] = useState([]);
  const [invoices, setInvoices] = useState({ results: [], hasMore: false });
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [files, setFiles] = useState([]);
  const [total, setTotal] = useState('0.00');
  const key = useRef(null);
  // Factura desde la que se abrió: queda elegida cuando cargan las de su proveedor.
  const preset = useRef(null);
  const form = useForm({ defaultValues: emptyValues() });
  const { control, reset, setValue, handleSubmit } = form;
  const supId = useWatch({ control, name: 'supId' });
  const amounts = useWatch({ control, name: 'amounts' });

  useImperativeHandle(ref, () => ({
    newItem(invoice = null) {
      key.current = newIdempotencyKey();
      preset.current = invoice?.purId ?? null;
      setChosen([]);
      setFiles([]);
      setTotal('0.00');
      setInvoices({ results: [], hasMore: false });
      reset({ ...emptyValues(), supId: invoice?.supId ?? null });
      setOpen(true);
      getPayableSuppliersAPI()
        .then(({ data }) => setSuppliers(data.filter((supplier) => supplier.openInvoices > 0)))
        .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los proveedores.')));
    }
  }));

  useEffect(() => {
    if (!open) return undefined;
    setChosen([]);
    setValue('amounts', {});
    setInvoices({ results: [], hasMore: false });
    if (!supId) return undefined;
    let current = true;
    setLoadingInvoices(true);
    getOpenInvoicesAPI(supId)
      .then(({ data }) => {
        if (!current) return;
        setInvoices(data);
        const invoice = data.results.find((item) => item.purId === preset.current);
        preset.current = null;
        if (invoice) {
          setValue(amountName(invoice.purId), invoice.balance);
          setChosen([invoice.purId]);
        }
      })
      .catch((err) => current && showError(apiErrorMessage(err, 'No se pudieron cargar las facturas.')))
      .finally(() => current && setLoadingInvoices(false));
    return () => {
      current = false;
    };
  }, [open, supId, setValue]);

  // Un valor a medio escribir no viaja: cuenta como 0 hasta completarse.
  const allocation = JSON.stringify(
    chosen.map((purId) => {
      const value = String(amounts?.[`p${purId}`] ?? '');
      return { amount: MONEY.test(value) ? value : '' };
    })
  );
  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      calculateSupplierPaymentAPI(JSON.parse(allocation))
        .then(({ data }) => current && setTotal(data.total))
        .catch((err) => current && showError(apiErrorMessage(err, 'No se pudo calcular el total.')));
    }, CALCULATE_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, allocation]);

  const supplierOptions = useMemo(
    () => suppliers.map((supplier) => ({ value: supplier.supId, label: `${supplier.name} (debe ${fMoneyText(supplier.balance)})` })),
    [suppliers]
  );

  const toggle = (invoice) => {
    const selected = chosen.includes(invoice.purId);
    // Al elegirla se propone todo su saldo; un abono se escribe encima.
    if (!selected) setValue(amountName(invoice.purId), invoice.balance);
    setChosen(selected ? chosen.filter((purId) => purId !== invoice.purId) : [...chosen, invoice.purId]);
  };

  const uploadAll = async (spmId) => {
    const failed = [];
    for (const file of files) {
      try {
        await uploadPaymentAttachmentAPI({ spmId, name: file.name, blob: file.blob }, file.id);
      } catch (err) {
        failed.push(`${file.name}: ${apiErrorMessage(err, 'no se pudo subir.')}`);
      }
    }
    return failed;
  };

  const submit = handleSubmit(async (values) => {
    if (!chosen.length) {
      showError('Elige al menos una factura para el pago.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await saveSupplierPaymentAPI(
        {
          supId: values.supId,
          date: values.date,
          method: values.method,
          reference: values.reference.trim() || null,
          notes: values.notes.trim() || null,
          invoices: chosen.map((purId) => ({ purId, amount: values.amounts[`p${purId}`] }))
        },
        key.current
      );
      const failed = await uploadAll(data.spmId);
      if (failed.length)
        showError(`${data.number} quedó registrado, pero faltan soportes. ${failed.join(' ')} Agrégalos desde el detalle del pago.`);
      else showSuccess(`${data.message} ${data.number}.`);
      setOpen(false);
      onSaved();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo registrar el pago.'));
    } finally {
      setSaving(false);
    }
  });

  return (
    <BaseDialog
      open={open}
      title="Registrar pago"
      onClose={() => setOpen(false)}
      onSubmit={submit}
      saving={saving}
      submitText="Registrar pago"
      savingText={files.length ? 'Guardando y subiendo…' : 'Guardando…'}
      maxWidth="md"
      fullScreenOnMobile
    >
      <FormProvider {...form}>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <SearchSelect
            name="supId"
            label="Proveedor"
            rules={REQUIRED}
            options={supplierOptions}
            noOptionsText="Ningún proveedor con facturas por pagar"
          />

          <Box>
            <Typography variant="subtitle1" sx={{ mb: 1 }}>
              Facturas que cubre este pago
            </Typography>
            {!supId && <Typography color="text.secondary">Elige el proveedor para ver sus facturas por pagar.</Typography>}
            {loadingInvoices && <CircularProgress size={24} aria-label="Cargando facturas" />}
            {supId && !loadingInvoices && !invoices.results.length && (
              <Typography color="text.secondary">Este proveedor no tiene facturas por pagar.</Typography>
            )}
            <Stack spacing={1} sx={{ maxHeight: { md: 340 }, overflowY: { md: 'auto' } }}>
              {invoices.results.map((invoice) => {
                const selected = chosen.includes(invoice.purId);
                return (
                  <Card key={invoice.purId} variant="outlined" sx={{ flexShrink: 0, borderColor: selected ? 'primary.main' : undefined }}>
                    <Box sx={{ p: 1, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 220px' }, gap: 1, alignItems: 'center' }}>
                      <Stack
                        component="label"
                        direction="row"
                        spacing={0.5}
                        sx={{ alignItems: 'center', minWidth: 0, minHeight: 44, cursor: 'pointer' }}
                      >
                        <Checkbox
                          checked={selected}
                          onChange={() => toggle(invoice)}
                          slotProps={{ input: { 'aria-label': `Pagar la factura ${invoice.invoiceNumber}` } }}
                        />
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                            {invoice.invoiceNumber}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" component="div">
                            {invoice.number} · Debe {fMoneyText(invoice.balance)}
                            {invoice.paymentState === 'PARTIAL' && ` de ${fMoneyText(invoice.total)}`}
                          </Typography>
                          {invoice.purchaseState === 'DRAFT' && (
                            <Chip size="small" variant="outlined" color="warning" label="Compra en borrador" sx={{ mt: 0.5 }} />
                          )}
                        </Box>
                      </Stack>
                      {selected && <MoneyField name={amountName(invoice.purId)} label="Valor a pagar" rules={AMOUNT_RULES} size="small" />}
                    </Box>
                  </Card>
                );
              })}
            </Stack>
            {invoices.hasMore && (
              <Alert severity="info" sx={{ mt: 1 }}>
                Se muestran las 200 facturas más antiguas. Para pagar otra, ábrela desde la pestaña Facturas.
              </Alert>
            )}
          </Box>

          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Typography variant="subtitle1">Total del pago</Typography>
            <Typography variant="h4" component="p" aria-live="polite">
              {fMoneyText(total)}
            </Typography>
          </Stack>

          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <DateField name="date" label="Fecha del pago" rules={REQUIRED} disableFuture />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <Controller
                name="method"
                control={control}
                rules={REQUIRED}
                render={({ field: { ref: inputRef, ...field }, fieldState: { error } }) => (
                  <TextField
                    {...field}
                    inputRef={inputRef}
                    select
                    fullWidth
                    required
                    label="Medio de pago"
                    error={Boolean(error)}
                    helperText={error?.message}
                  >
                    {METHOD_OPTIONS.map((option) => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <TextInput name="reference" label="Número del comprobante" maxLength={60} />
            </Grid>
            <Grid size={{ xs: 12 }}>
              <TextInput name="notes" label="Observaciones" type="textarea" minRows={2} maxLength={500} />
            </Grid>
          </Grid>

          <Box>
            <Typography variant="subtitle1" sx={{ mb: 1 }}>
              Soportes del pago
            </Typography>
            <AttachmentButtons
              room={MAX_ATTACHMENTS - files.length}
              disabled={saving}
              onPick={(picked) => setFiles([...files, ...picked])}
            />
            <Stack spacing={0.5} sx={{ mt: 1 }}>
              {files.map((file) => (
                <Stack key={file.id} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                    {file.name} <Typography variant="caption">({fileSizeText(file.blob.size)})</Typography>
                  </Typography>
                  <IconButton
                    color="error"
                    aria-label={`Quitar ${file.name}`}
                    disabled={saving}
                    onClick={() => setFiles(files.filter((item) => item.id !== file.id))}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Stack>
              ))}
            </Stack>
            {!files.length && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                Puedes agregarlos después; mientras tanto, el pago aparece como “Sin soporte”.
              </Typography>
            )}
          </Box>
        </Stack>
      </FormProvider>
    </BaseDialog>
  );
});

PaymentDialog.propTypes = { onSaved: PropTypes.func.isRequired };

export default PaymentDialog;
