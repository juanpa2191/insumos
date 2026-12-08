// Registrar o editar una venta en borrador (docs/specs/SPEC_VENTAS.md, "Pantallas"), como la caja de la
// compra. En pantalla ancha, dividida: a la izquierda la tabla editable de líneas y a la derecha, fijo,
// el panel con cliente, dirección de entrega, fecha, lector de códigos y buscador de productos. En el
// teléfono, pantalla completa: el panel arriba y las líneas en tarjetas. Pie fijo con el total.
//
// Al agregar un producto se propone el lote con existencia que vence primero (FEFO); si la cantidad no
// alcanza en ese lote, la línea se parte y sigue con el siguiente lote. "Guardar borrador" no toca el
// inventario ni lo reserva; "Guardar y despachar" lo saca. Los importes los calcula el servidor
// (DEC-024), que vuelve a aplicar todas las reglas al guardar y al despachar (existencia, vencidos).
import PropTypes from 'prop-types';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm } from 'react-hook-form';
import {
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  createFilterOptions,
  Dialog,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { customersApi } from 'api/requests/customersApi';
import { getProductByBarcodeAPI } from 'api/requests/productsApi';
import { calculateSaleAPI, dispatchSaleAPI, getAvailableLotsAPI, getCustomerAddressesAPI, getLotSerialsAPI, getSaleAPI, saveSaleAPI } from 'api/requests/salesApi';
import useCanDo from 'hooks/useCanDo';
import useConfirm from 'hooks/useConfirm';
import BarcodeInput from 'ui-component/extended/BarcodeInput';
import DateField from 'ui-component/forms/DateField';
import FormSection from 'ui-component/forms/FormSection';
import { scanFeedback } from 'utils/barcode';
import { todayDateOnly } from 'utils/dateValue';
import { fMoneyText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import CustomerDialog from 'views/partners/customers/components/CustomerDialog';
import { allocateFefo, lineFromDetail, lineFromProduct, MONEY, quantityOf, takenByLot, toPayload } from '../saleOptions';
import SaleLines from './SaleLines';
import SaleProductSearch from './SaleProductSearch';

const EMPTY = { salId: 0, cusId: null, cadId: '', saleDate: '', notes: '', lines: [] };

const filterCustomers = createFilterOptions();

/** Lo escrito en el buscador de clientes, para el formulario del cliente nuevo (como en la compra). */
const customerDraft = (typed) => {
  const textTyped = (typed ?? '').trim();
  if (!textTyped) return {};
  if (/^[\d.\s-]+$/.test(textTyped)) return { documentNumber: textTyped.split('-')[0].replace(/\D/g, '') };
  return { businessName: textTyped.toUpperCase() };
};

const sameLot = (a, b) => (a ?? '').trim().toUpperCase() === (b ?? '').trim().toUpperCase();

/** Líneas con datos completos para la vista previa de importes; las demás cuentan como 0. */
const previewLines = (lines) =>
  lines.map((l) => ({ quantity: quantityOf(l), unitPrice: MONEY.test(String(l.unitPrice).trim()) ? String(l.unitPrice).trim() : '0' }));

const addressLabel = (a) => [a.name, a.address, a.cityText].filter(Boolean).join(' · ');

const SaleDialog = forwardRef(function SaleDialog({ onSaved }, ref) {
  const canDo = useCanDo();
  const confirm = useConfirm();
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [amounts, setAmounts] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const [lotsByProduct, setLotsByProduct] = useState({});
  const saveKey = useRef(null);
  const dispatchKey = useRef(null);
  const lotsCache = useRef(new Map());
  const scanner = useRef(null);
  const customerDialog = useRef(null);
  const methods = useForm({ defaultValues: EMPTY });
  const { control, getValues, setValue, watch } = methods;
  const lines = useFieldArray({ control, name: 'lines', keyName: 'fieldId' });
  const [salId, cusId, saleDate] = watch(['salId', 'cusId', 'saleDate']);
  const watchedLines = watch('lines');
  const takenLots = takenByLot(watchedLines ?? []);
  const previewKey = JSON.stringify(previewLines(watchedLines ?? []));

  const canDispatch = canDo('sales.sales.dispatch');
  const canCreateCustomer = canDo('partners.customers.create');
  const canEditPrice = canDo('admin.products.editPrice');

  // Importes calculados por el servidor, 400 ms después del último cambio.
  useEffect(() => {
    if (!open) return undefined;
    const body = JSON.parse(previewKey);
    if (body.length === 0) {
      setAmounts(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      calculateSaleAPI(body)
        .then(({ data }) => current && setAmounts(data))
        .catch(() => current && setAmounts(null));
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, previewKey]);

  /** Producto y lotes con existencia a la fecha de la venta; una consulta por producto y fecha. */
  const availability = useCallback(async (prdId) => {
    const date = getValues('saleDate') || todayDateOnly();
    const cacheKey = `${prdId}-${date}`;
    if (!lotsCache.current.has(cacheKey)) {
      lotsCache.current.set(
        cacheKey,
        getAvailableLotsAPI(prdId, date).then(({ data }) => data)
      );
    }
    try {
      const data = await lotsCache.current.get(cacheKey);
      setLotsByProduct((current) => (current[prdId] === data.lots ? current : { ...current, [prdId]: data.lots }));
      return data;
    } catch (err) {
      lotsCache.current.delete(cacheKey);
      throw err;
    }
  }, [getValues]);

  /** Vuelve a pedir los lotes de los productos de las líneas (al cambiar la fecha o tras un rechazo). */
  const refreshLots = useCallback(() => {
    lotsCache.current = new Map();
    const ids = [...new Set((getValues('lines') ?? []).filter((l) => l.tracksStock).map((l) => l.prdId))];
    ids.forEach((id) => availability(id).catch(() => {}));
  }, [availability, getValues]);

  // Las líneas de un borrador abierto y el cambio de fecha (cambia qué lote está vencido).
  const stockProducts = [...new Set((watchedLines ?? []).filter((l) => l.tracksStock).map((l) => l.prdId))].join(',');
  useEffect(() => {
    if (!open || !stockProducts) return;
    stockProducts.split(',').forEach((id) => availability(Number(id)).catch(() => {}));
  }, [open, stockProducts, saleDate, availability]);

  const stockByLot = useMemo(() => {
    const map = new Map();
    Object.values(lotsByProduct).forEach((lots) => lots.forEach((l) => map.set(l.lotId, l.stock)));
    return map;
  }, [lotsByProduct]);
  const stockOf = useCallback((lotId) => stockByLot.get(lotId) ?? 0, [stockByLot]);

  const loadCustomers = async (includeId) => setCustomers((await customersApi.select(includeId || undefined)).data);

  /** Direcciones activas del cliente; si la elegida no está entre ellas, la principal. */
  const loadAddresses = async (customerId, keepCadId = null) => {
    if (!customerId) {
      setAddresses([]);
      setValue('cadId', '');
      return;
    }
    const { data } = await getCustomerAddressesAPI(customerId);
    setAddresses(data);
    const kept = keepCadId && data.some((a) => a.cadId === keepCadId);
    if (!kept) setValue('cadId', data.find((a) => a.isMain)?.cadId ?? data[0]?.cadId ?? '', { shouldValidate: Boolean(data.length) });
  };

  const start = async (load) => {
    lotsCache.current = new Map();
    setLotsByProduct({});
    dispatchKey.current = newIdempotencyKey();
    setAmounts(null);
    setHighlight(null);
    setAddresses([]);
    setOpen(true);
    setLoading(true);
    try {
      await load();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo cargar la venta.'));
      setOpen(false);
    } finally {
      setLoading(false);
    }
  };

  useImperativeHandle(ref, () => ({
    newItem() {
      saveKey.current = newIdempotencyKey();
      methods.reset({ ...EMPTY, saleDate: todayDateOnly() });
      return start(() => loadCustomers());
    },
    editItem(row) {
      saveKey.current = null;
      methods.reset({ ...EMPTY, salId: row.salId });
      return start(async () => {
        const { data } = await getSaleAPI(row.salId);
        await loadCustomers(data.cusId);
        methods.reset({
          salId: data.salId,
          cusId: data.cusId,
          cadId: data.cadId,
          saleDate: data.saleDate,
          notes: data.notes ?? '',
          lines: data.lines.map(lineFromDetail)
        });
        const { data: active } = await getCustomerAddressesAPI(data.cusId);
        // La dirección del borrador puede estar inactiva: se muestra igual para no perderla.
        setAddresses(active.some((a) => a.cadId === data.cadId) || !data.address ? active : [data.address, ...active]);
      });
    }
  }));

  const flash = (key) => {
    setHighlight(key);
    setTimeout(() => setHighlight((current) => (current === key ? null : current)), 1500);
  };

  /**
   * Reparte la cantidad de una línea entre los lotes (FEFO) si su lote no alcanza: la línea se queda con
   * lo que hay y lo demás pasa a la línea del siguiente lote (nueva o existente). Avisa si no alcanza.
   */
  const rebalance = useCallback(
    (index) => {
      const all = getValues('lines');
      const line = all[index];
      if (!line?.tracksStock) return;
      const wanted = quantityOf(line);
      const lots = lotsByProduct[line.prdId];
      if (!wanted || !lots) return;
      const { parts, missing } = allocateFefo(lots, takenByLot(all, index), wanted, line.lotId);
      if (parts.length === 0) {
        showError(`No hay existencia disponible de ${line.code}.`);
        return;
      }
      const [first, ...rest] = parts;
      if (first.lot.lotId !== line.lotId || first.quantity !== wanted) {
        lines.update(index, {
          ...line,
          lotId: first.lot.lotId,
          lotNumber: first.lot.lotNumber,
          expiryDate: first.lot.expiryDate,
          quantity: String(first.quantity),
          serIds: first.lot.lotId === line.lotId ? line.serIds : []
        });
      }
      rest.forEach((part, i) => {
        const current = getValues('lines');
        const same = current.findIndex((l) => l.prdId === line.prdId && l.lotId === part.lot.lotId);
        if (same >= 0) {
          lines.update(same, { ...current[same], quantity: String(quantityOf(current[same]) + part.quantity) });
          return;
        }
        lines.insert(index + 1 + i, {
          ...lineFromProduct({ prdId: line.prdId, code: line.code, name: line.name, tracksStock: true, usesSerial: line.usesSerial, salePrice: line.unitPrice }, part.lot),
          currentSalePrice: line.currentSalePrice,
          updateProductPrice: line.updateProductPrice,
          quantity: String(part.quantity)
        });
      });
      if (rest.length) showSuccess(`${line.code}: se partió en ${parts.length} lotes, empezando por el que vence primero.`);
      if (missing > 0) {
        const available = wanted - missing;
        showError(`De ${line.code} solo hay ${available} ${available === 1 ? 'disponible' : 'disponibles'}; faltan ${missing}.`);
      }
    },
    [getValues, lines, lotsByProduct]
  );

  /**
   * Agrega un producto: un servicio, sin lote; uno con inventario, en el lote leído (GS1) si tiene
   * existencia y no está vencido, o en el que vence primero. Si ya hay una línea de ese producto y lote,
   * le suma 1.
   */
  const addProduct = async (prdId, scanned = {}) => {
    const { product, lots } = await availability(prdId);
    if (!product.tracksStock) {
      const line = lineFromProduct(product, null);
      lines.prepend(line);
      flash(line.key);
      return true;
    }
    let preferred = null;
    if (scanned.lotId) {
      preferred = lots.find((l) => l.lotId === scanned.lotId && l.sellable) ?? null;
      if (!preferred) showError(`El lote elegido de ${product.code} ya no tiene existencia vendible: se usa el que vence primero.`);
    } else if (scanned.lotNumber) {
      preferred = lots.find((l) => sameLot(l.lotNumber, scanned.lotNumber)) ?? null;
      if (!preferred) showError(`El lote ${scanned.lotNumber} de ${product.code} no tiene existencia: se usa el que vence primero.`);
      else if (!preferred.sellable) {
        showError(`El lote ${preferred.lotNumber} de ${product.code} está vencido: se usa el que vence primero.`);
        preferred = null;
      }
    }
    const current = getValues('lines');
    const { parts } = allocateFefo(lots, takenByLot(current), 1, preferred?.lotId ?? null);
    if (parts.length === 0) {
      showError(`Sin existencia vendible de ${product.code} · ${product.name}.`);
      return false;
    }
    const { lot } = parts[0];
    let serIds = [];
    if (scanned.serial && product.usesSerial) {
      const { data } = await getLotSerialsAPI(lot.lotId).catch(() => ({ data: [] }));
      const match = data.find((s) => sameLot(s.serial, scanned.serial));
      if (match) serIds = [match.serId];
    }
    const index = current.findIndex((l) => l.prdId === product.prdId && l.lotId === lot.lotId);
    if (index >= 0) {
      const line = current[index];
      lines.update(index, { ...line, quantity: String(quantityOf(line) + 1), serIds: [...new Set([...line.serIds, ...serIds])] });
      flash(line.key);
      return true;
    }
    const line = lineFromProduct(product, lot, { serIds });
    lines.prepend(line);
    flash(line.key);
    return true;
  };

  const onPick = async (option) => {
    try {
      // Cada opción es un lote (DESGLOSE_LOTE_MARCA_REGISTRO): la línea queda en ese lote.
      await addProduct(option.prdId, { lotId: option.lotId });
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo agregar el producto.'));
    }
  };

  const onScan = async (text) => {
    setScanBusy(true);
    try {
      const { data } = await getProductByBarcodeAPI(text);
      const added = await addProduct(data.prdId, { lotNumber: data.lotNumber, serial: data.serial });
      scanFeedback(added);
    } catch (err) {
      scanFeedback(false);
      showError(apiErrorMessage(err, 'No se pudo leer el código.'));
    } finally {
      setScanBusy(false);
      scanner.current?.focus();
    }
  };

  const save = async (values) => {
    const { data } = await saveSaleAPI(toPayload(values, { canEditPrice }), saveKey.current);
    if (!values.salId) {
      // Creada: los siguientes intentos editan el mismo borrador.
      setValue('salId', data.salId);
      saveKey.current = null;
    }
    return data;
  };

  const submit = (andDispatch) =>
    methods.handleSubmit(async (values) => {
      if (values.lines.length === 0 && andDispatch) {
        showError('La venta no tiene productos.');
        return;
      }
      if (
        andDispatch &&
        !(await confirm({
          title: '¿Guardar y despachar?',
          message: 'La mercancía sale del inventario de los lotes elegidos. Después solo se puede anular.',
          confirmText: 'Despachar'
        }))
      )
        return;
      setBusy(andDispatch ? 'dispatch' : 'save');
      try {
        const saved = await save(values);
        if (andDispatch) {
          const { data } = await dispatchSaleAPI(saved.salId, dispatchKey.current);
          showSuccess(data.message);
        } else {
          showSuccess(saved.message);
        }
        setOpen(false);
        onSaved();
      } catch (err) {
        showError(apiErrorMessage(err, andDispatch ? 'No se pudo despachar la venta.' : 'No se pudo guardar la venta.'));
        // Un rechazo por existencia o vencimiento: se vuelven a pedir los lotes para ver lo que hay.
        refreshLots();
        // Un error al despachar deja el borrador guardado: la lista se refresca detrás.
        if (getValues('salId')) onSaved();
      } finally {
        setBusy(null);
      }
    });

  const close = () => {
    if (!busy) setOpen(false);
  };

  const customerOption = customers.find((c) => c.value === cusId) ?? null;
  const lineCount = watchedLines?.length ?? 0;
  const saveLabel = isMobile ? 'Guardar' : 'Guardar borrador';
  const dispatchLabel = isMobile ? 'Despachar' : 'Guardar y despachar';

  return (
    <Dialog
      open={open}
      onClose={(_e, reason) => reason !== 'backdropClick' && close()}
      fullScreen={isMobile}
      fullWidth
      maxWidth="xl"
      // Alto fijo en pantalla ancha: la modal no cambia de tamaño a medida que se agregan productos.
      sx={{ '& .MuiDialog-paper': { height: { sm: 'calc(100% - 64px)' } } }}
    >
      <DialogTitle sx={{ pr: 6 }}>
        {salId ? 'Editar venta' : 'Registrar venta'}
        <IconButton aria-label="Cerrar" onClick={close} disabled={Boolean(busy)} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: { xs: 2, sm: 3 } }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress aria-label="Cargando" />
          </Box>
        ) : (
          <FormProvider {...methods}>
            {/* Sin envío con Enter: una pistola que escribe en otro campo no debe guardar la venta. */}
            <Box
              component="form"
              noValidate
              onSubmit={(e) => e.preventDefault()}
              sx={{
                display: 'grid',
                gap: 2,
                alignItems: 'start',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 340px' }
              }}
            >
              {/* Panel de la venta: arriba en el teléfono; a la derecha y siempre a la vista en pantalla ancha. */}
              <Stack spacing={2} sx={{ order: { lg: 2 }, position: { lg: 'sticky' }, top: { lg: 0 }, zIndex: 2 }}>
                <FormSection title="Venta">
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    <Controller
                      name="cusId"
                      rules={{ required: 'El cliente es requerido.' }}
                      render={({ field, fieldState }) => (
                        <Autocomplete
                          options={customers}
                          value={customerOption}
                          onChange={async (_e, option) => {
                            if (option?.create) {
                              customerDialog.current.newItem(customerDraft(option.typed));
                              return;
                            }
                            field.onChange(option?.value ?? null);
                            await loadAddresses(option?.value ?? null).catch((err) =>
                              showError(apiErrorMessage(err, 'No se pudieron cargar las direcciones.'))
                            );
                          }}
                          getOptionLabel={(o) => o.label}
                          isOptionEqualToValue={(a, b) => a.value === b.value}
                          // Cliente nuevo sin salir de la venta: la última opción abre su formulario.
                          filterOptions={(options, params) => {
                            const found = filterCustomers(options, params);
                            if (!canCreateCustomer) return found;
                            const typed = params.inputValue.trim();
                            return [...found, { create: true, typed, label: typed ? `Crear cliente "${typed}"` : 'Crear cliente nuevo' }];
                          }}
                          renderOption={({ key, ...props }, option) => (
                            <li key={key} {...props}>
                              {option.create ? (
                                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'primary.main', fontWeight: 600 }}>
                                  <AddIcon fontSize="small" />
                                  <span>{option.label}</span>
                                </Stack>
                              ) : (
                                option.label
                              )}
                            </li>
                          )}
                          renderInput={(params) => (
                            <TextField {...params} label="Cliente" required error={Boolean(fieldState.error)} helperText={fieldState.error?.message} />
                          )}
                        />
                      )}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    <Controller
                      name="cadId"
                      rules={{ required: 'Elige la dirección de entrega.' }}
                      render={({ field, fieldState }) => (
                        <TextField
                          {...field}
                          select
                          fullWidth
                          required
                          label="Dirección de entrega"
                          disabled={!cusId}
                          error={Boolean(fieldState.error)}
                          helperText={fieldState.error?.message ?? (!cusId ? 'Elige el cliente primero.' : undefined)}
                        >
                          {addresses.map((a) => (
                            <MenuItem key={a.cadId} value={a.cadId}>
                              <Typography variant="body2" sx={{ whiteSpace: 'normal' }}>
                                {addressLabel(a)}
                                {a.isMain && ' (principal)'}
                              </Typography>
                            </MenuItem>
                          ))}
                        </TextField>
                      )}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3, lg: 6 }}>
                    {/* Contra esta fecha se juzga si un lote está vencido (SPEC_VENTAS, decisión 6). */}
                    <DateField
                      name="saleDate"
                      label="Fecha"
                      disableFuture
                      rules={{
                        required: 'Requerida.',
                        validate: { notFuture: (v) => !v || v <= todayDateOnly() || 'No puede ser futura.' }
                      }}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 9, lg: 6 }}>
                    <Controller
                      name="notes"
                      rules={{ maxLength: { value: 500, message: 'Máximo 500 caracteres.' } }}
                      render={({ field, fieldState }) => (
                        <TextField {...field} fullWidth label="Observaciones" error={Boolean(fieldState.error)} helperText={fieldState.error?.message} />
                      )}
                    />
                  </Grid>
                </FormSection>
                <FormSection title="Agregar producto">
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    <BarcodeInput ref={scanner} onScan={onScan} busy={scanBusy} helperText="Pistola: lee y sigue. Cámara: botón de la derecha." />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    <SaleProductSearch onSelect={onPick} date={saleDate} taken={takenLots} />
                  </Grid>
                </FormSection>
              </Stack>

              <Box sx={{ order: { lg: 1 }, minWidth: 0 }}>
                <SaleLines
                  fieldArray={lines}
                  amounts={amounts}
                  lotsByProduct={lotsByProduct}
                  highlight={highlight}
                  stockOf={stockOf}
                  onQuantityBlur={rebalance}
                  canEditPrice={canEditPrice}
                />
              </Box>
            </Box>
          </FormProvider>
        )}
      </DialogContent>
      <Box sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 1.5, flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {lineCount} {lineCount === 1 ? 'producto' : 'productos'}
          </Typography>
          <Typography variant="h4" component="p">
            Total {fMoneyText(amounts?.total ?? '0')}
          </Typography>
        </Stack>
        {/* En móvil, una sola fila (la ✕ cierra): la pantalla queda para las líneas. */}
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', '& > .MuiButton-root': { flex: { xs: 1, sm: 'none' } } }}>
          <Button color="inherit" onClick={close} disabled={Boolean(busy)} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
            Cancelar
          </Button>
          <Button variant="outlined" onClick={submit(false)} disabled={loading || Boolean(busy)}>
            {busy === 'save' ? 'Guardando…' : saveLabel}
          </Button>
          {canDispatch && (
            <Button variant="contained" onClick={submit(true)} disabled={loading || Boolean(busy) || lineCount === 0}>
              {busy === 'dispatch' ? 'Despachando…' : dispatchLabel}
            </Button>
          )}
        </Stack>
      </Box>
      {canCreateCustomer && (
        <CustomerDialog
          ref={customerDialog}
          onCreated={async (newCusId) => {
            // El nuevo queda en la lista y elegido, con su dirección principal.
            await loadCustomers(newCusId).catch(() => {});
            setValue('cusId', newCusId, { shouldDirty: true, shouldValidate: true });
            await loadAddresses(newCusId).catch(() => {});
          }}
        />
      )}
    </Dialog>
  );
});

SaleDialog.propTypes = { onSaved: PropTypes.func.isRequired };

export default SaleDialog;
