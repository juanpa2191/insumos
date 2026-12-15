// Registrar o editar una compra en borrador (docs/specs/SPEC_COMPRAS.md, "Pantallas"), como una caja
// de punto de venta. En pantalla ancha, dividida: a la izquierda la tabla editable de líneas y a la
// derecha, fijo, el panel con proveedor, factura, fecha, lector de códigos (pistola o cámara) y buscador
// de productos. En el teléfono, pantalla completa: el panel arriba y las líneas en tarjetas. Pie fijo con
// subtotal, IVA y total para comparar con la factura. "Guardar borrador" no toca el inventario; "Guardar y confirmar" además lo hace entrar.
// Los importes los calcula el servidor (DEC-024); las reglas las vuelve a aplicar al guardar.
// "Cargar factura (foto)" llena la compra con lo leído (DESGLOSE_LECTURA_FOTO): lo reconocido entra como
// línea; lo sugerido y lo que no tiene producto queda en "Renglones por revisar", y no se guarda mientras
// quede alguno sin decidir. Una factura que llegó por correo (SPEC_FACTURAS_CORREO) se abre igual, con
// `receivedItem`: al guardar, queda registrada con su compra.
import PropTypes from 'prop-types';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm } from 'react-hook-form';
import {
  Alert,
  Autocomplete,
  createFilterOptions,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  Stack,
  TextField,
  Typography,
  useMediaQuery
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { suppliersApi } from 'api/requests/suppliersApi';
import { brandsApi } from 'api/requests/brandsApi';
import { laboratoriesApi } from 'api/requests/laboratoriesApi';
import { getProductByBarcodeAPI } from 'api/requests/productsApi';
import {
  calculatePurchaseAPI,
  confirmPurchaseAPI,
  convertInvoiceUnitsAPI,
  getProductLotsAPI,
  getPurchaseAPI,
  getSupplierInvoicePrefixesAPI,
  getSupplierProductCostAPI,
  savePurchaseAPI
} from 'api/requests/purchasesApi';
import { getReceivedInvoiceProposalAPI } from 'api/requests/receivedInvoicesApi';
import useCanDo from 'hooks/useCanDo';
import BarcodeInput from 'ui-component/extended/BarcodeInput';
import { displayBarcode, scanFeedback } from 'utils/barcode';
import { fMoneyText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import DateField from 'ui-component/forms/DateField';
import PercentField from 'ui-component/forms/PercentField';
import FormSection from 'ui-component/forms/FormSection';
import { todayDateOnly } from 'utils/dateValue';
import {
  identityOf,
  INVOICE,
  isInvoicePrefixOnly,
  isDiscountInRange,
  isRateInRange,
  lineFromDetail,
  lineFromProduct,
  lineFromReading,
  lotKey,
  MONEY,
  newLineKey,
  READ_MARKS,
  toPayload,
  withInvoicePrefix
} from '../purchaseOptions';
import InvoiceReader from './InvoiceReader';
import InvoiceReview from './InvoiceReview';
import AssignBarcodeDialog from './AssignBarcodeDialog';
import ProductSearch from './ProductSearch';
import SupplierDialog from 'views/partners/suppliers/components/SupplierDialog';
import PurchaseLines from './PurchaseLines';

// invoiceDate es la fecha de pago (DESGLOSE_DESCUENTO_FECHA_PAGO): empieza vacía y la escribe el usuario.
const EMPTY = { purId: 0, supId: null, invoiceNumber: '', invoiceDate: '', discountPercent: '', notes: '', lines: [] };

const filterSuppliers = createFilterOptions();

/**
 * Lo escrito en el buscador de proveedores, para el formulario del proveedor nuevo: si son cifras, el
 * número de documento (sin puntos ni dígito); si no, la razón social.
 */
const supplierDraft = (typed) => {
  const textTyped = (typed ?? '').trim();
  if (!textTyped) return {};
  if (/^[\d.\s-]+$/.test(textTyped)) return { documentNumber: textTyped.split('-')[0].replace(/\D/g, '') };
  return { businessName: textTyped.toUpperCase() };
};

const dialogTitle = (purId, received) => {
  if (received) return received.invoiceNumber ? `Verificar factura ${received.invoiceNumber}` : 'Verificar factura';
  return purId ? 'Editar compra' : 'Registrar compra';
};

/** Proveedor nuevo: lo que se escribió en el buscador o, si nada, el de la factura que llegó por correo. */
const newSupplierDraft = (typed, received) =>
  !typed && received
    ? { documentNumber: received.supplierNit ?? '', businessName: (received.supplierName ?? '').toUpperCase() }
    : supplierDraft(typed);

const PENDING_REVIEW = 'Revisa los renglones de la factura antes de guardar.';
const countMarks = (rows) => ({
  rows: rows.length,
  recognized: rows.filter((r) => r.mark === READ_MARKS.RECOGNIZED).length,
  suggested: rows.filter((r) => r.mark === READ_MARKS.SUGGESTED).length,
  none: rows.filter((r) => r.mark === READ_MARKS.NONE).length
});
const addCounts = (a, b) => ({
  rows: a.rows + b.rows,
  recognized: a.recognized + b.recognized,
  suggested: a.suggested + b.suggested,
  none: a.none + b.none
});

const sameLot = (a, b) => (a ?? '').trim().toUpperCase() === (b ?? '').trim().toUpperCase();

/** Descuento escrito o 0 si está vacío o fuera de rango (el guardado lo rechaza con su mensaje). */
const discountOf = (value) => {
  const text = String(value ?? '').trim();
  return isDiscountInRange(text) ? text : '0';
};

/** Líneas con datos completos para la vista previa de importes; las demás cuentan como 0. */
const previewLines = (lines) =>
  lines.map((l) => {
    const quantity = /^\d{1,7}$/.test(String(l.quantity)) ? Number.parseInt(l.quantity, 10) : 0;
    const unitCost = MONEY.test(String(l.unitCost).trim()) ? String(l.unitCost).trim() : '0';
    const rate = String(l.vatRate ?? '').trim() || '0';
    return { quantity, unitCost, discountPercent: discountOf(l.discountPercent), vatRate: isRateInRange(rate) ? rate : '0' };
  });

const PurchaseDialog = forwardRef(function PurchaseDialog({ onSaved }, ref) {
  const canDo = useCanDo();
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [suppliers, setSuppliers] = useState([]);
  const [amounts, setAmounts] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const [unknownScan, setUnknownScan] = useState(null);
  // Factura leída en revisión: resumen, avisos y renglones por decidir (DESGLOSE_LECTURA_FOTO).
  const [review, setReview] = useState(null);
  const saveKey = useRef(null);
  // Factura recibida por correo de la que sale la compra: { rinId, supplierNit, supplierName, invoiceNumber }.
  const [received, setReceived] = useState(null);
  const confirmKey = useRef(null);
  const costCache = useRef(new Map());
  const lotsCache = useRef(new Map());
  const [lotsByProduct, setLotsByProduct] = useState({});
  // Marcas y laboratorios activos para la línea (los del lote o el producto, aunque estén inactivos, los agrega la línea).
  const [catalogs, setCatalogs] = useState({ brands: [], laboratories: [] });
  const scanner = useRef(null);
  const methods = useForm({ defaultValues: EMPTY });
  const { control, getValues, setValue, watch } = methods;
  const lines = useFieldArray({ control, name: 'lines', keyName: 'fieldId' });
  const [purId, supId, purchaseDiscount] = watch(['purId', 'supId', 'discountPercent']);
  const watchedLines = watch('lines');
  const [prefixes, setPrefixes] = useState([]);

  // Siglas del proveedor (FEVM, FEM, FAC…) sacadas de sus compras: al elegirlo, si el número de factura
  // está vacío o es solo una sigla, se escribe la más reciente y el usuario completa el número.
  useEffect(() => {
    if (!supId) {
      setPrefixes([]);
      return undefined;
    }
    let current = true;
    getSupplierInvoicePrefixesAPI(supId)
      .then(({ data }) => {
        if (!current) return;
        setPrefixes(data);
        if (data.length && isInvoicePrefixOnly(getValues('invoiceNumber')))
          setValue('invoiceNumber', `${data[0].prefix}-`, { shouldDirty: true });
      })
      .catch(() => current && setPrefixes([]));
    return () => {
      current = false;
    };
  }, [supId, getValues, setValue]);
  const previewKey = JSON.stringify({ lines: previewLines(watchedLines ?? []), discountPercent: discountOf(purchaseDiscount) });

  const canConfirm = canDo('purchasing.purchases.confirm');
  const canAssign = canDo('admin.products.edit');
  const canEditPrice = canDo('admin.products.editPrice');
  const canCreateSupplier = canDo('partners.suppliers.create');
  const supplierDialog = useRef(null);

  // Importes calculados por el servidor, 400 ms después del último cambio.
  useEffect(() => {
    if (!open) return undefined;
    const body = JSON.parse(previewKey);
    if (body.lines.length === 0) {
      setAmounts(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      calculatePurchaseAPI(body)
        .then(({ data }) => current && setAmounts(data))
        .catch(() => current && setAmounts(null));
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, previewKey]);

  const loadSuppliers = async (includeId) => setSuppliers((await suppliersApi.select(includeId || undefined)).data);

  const start = async (load) => {
    costCache.current = new Map();
    lotsCache.current = new Map();
    setLotsByProduct({});
    confirmKey.current = newIdempotencyKey();
    setAmounts(null);
    setHighlight(null);
    setReview(null);
    setOpen(true);
    setLoading(true);
    try {
      const catalogsLoaded = Promise.all([brandsApi.select(), laboratoriesApi.select()]).then(([brands, laboratories]) =>
        setCatalogs({ brands: brands.data, laboratories: laboratories.data })
      );
      await Promise.all([load(), catalogsLoaded]);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo cargar la compra.'));
      setOpen(false);
    } finally {
      setLoading(false);
    }
  };

  useImperativeHandle(ref, () => ({
    newItem() {
      saveKey.current = newIdempotencyKey();
      setReceived(null);
      methods.reset({ ...EMPTY });
      return start(() => loadSuppliers());
    },
    receivedItem(row) {
      saveKey.current = newIdempotencyKey();
      setReceived(row);
      methods.reset({ ...EMPTY });
      return start(async () => {
        const [{ data }] = await Promise.all([getReceivedInvoiceProposalAPI(row.rinId), loadSuppliers()]);
        await onInvoiceRead(data, 'replace');
      });
    },
    editItem(row) {
      saveKey.current = null;
      setReceived(null);
      methods.reset({ ...EMPTY, purId: row.purId });
      return start(async () => {
        const { data } = await getPurchaseAPI(row.purId);
        await loadSuppliers(data.supId);
        methods.reset({
          purId: data.purId,
          supId: data.supId,
          invoiceNumber: data.invoiceNumber,
          invoiceDate: data.invoiceDate,
          discountPercent: data.discountPercent === '0.00' ? '' : (data.discountPercent ?? ''),
          notes: data.notes ?? '',
          lines: data.lines.map(lineFromDetail)
        });
      });
    }
  }));

  /** Costo, descuento e IVA propuestos para el producto con el proveedor elegido (los últimos; si no hay, costo 0 y el IVA del producto). */
  const proposal = async (prdId) => {
    const supplier = getValues('supId');
    if (!supplier) return {};
    const cacheKey = `${supplier}-${prdId}`;
    if (!costCache.current.has(cacheKey)) {
      const { data } = await getSupplierProductCostAPI(supplier, prdId).catch(() => ({ data: {} }));
      costCache.current.set(cacheKey, data);
    }
    const cost = costCache.current.get(cacheKey);
    const discountPercent = cost.discountPercent && cost.discountPercent !== '0.00' ? cost.discountPercent : '';
    return { unitCost: cost.unitCost ?? '0', discountPercent, vatRate: cost.vatRate ?? '0' };
  };

  /** Lotes ya recibidos del producto (el último primero), una sola consulta por producto. */
  const productLots = useCallback(async (prdId) => {
    if (!lotsCache.current.has(prdId)) {
      lotsCache.current.set(
        prdId,
        getProductLotsAPI(prdId)
          .then(({ data }) => data)
          .catch(() => [])
      );
    }
    const lots = await lotsCache.current.get(prdId);
    setLotsByProduct((current) => (current[prdId] === lots ? current : { ...current, [prdId]: lots }));
    return lots;
  }, []);

  // Las líneas de un borrador abierto también ofrecen sus lotes.
  const lotProducts = [...new Set((watchedLines ?? []).filter((l) => l.tracksLot).map((l) => l.prdId))].join(',');
  useEffect(() => {
    if (!open || !lotProducts) return;
    lotProducts.split(',').forEach((id) => productLots(Number(id)));
  }, [open, lotProducts, productLots]);

  /**
   * Lote y vencimiento propuestos: los del código GS1 si los trae; si no, los del último lote recibido.
   * Si el código trae solo el lote, el vencimiento sale de ese lote cuando ya se recibió antes.
   */
  const lotProposal = async (product, scanned) => {
    if (!product.tracksLot && !product.tracksExpiry) return {};
    const lots = await productLots(product.prdId ?? product.value);
    // Un lote ya recibido trae también su marca, laboratorio y registro (no cambian: DESGLOSE_LOTE_MARCA_REGISTRO).
    if (scanned.lotNumber) {
      const known = lots.find((l) => sameLot(l.lotNumber, scanned.lotNumber));
      return {
        lotNumber: scanned.lotNumber,
        expiryDate: scanned.expiryDate || (known?.expiryDate ?? ''),
        ...(known ? identityOf(known) : {})
      };
    }
    const last = product.tracksLot ? lots[0] : null;
    return {
      lotNumber: last?.lotNumber ?? '',
      expiryDate: scanned.expiryDate || (product.tracksExpiry ? (last?.expiryDate ?? '') : ''),
      ...(last ? identityOf(last) : {})
    };
  };

  const flash = (key) => {
    setHighlight(key);
    setTimeout(() => setHighlight((current) => (current === key ? null : current)), 1500);
  };

  /** Agrega un producto como línea nueva, con el costo propuesto. */
  const appendProduct = async (product, extra = {}) => {
    const [cost, lot] = await Promise.all([proposal(product.prdId ?? product.value), lotProposal(product, extra)]);
    const line = lineFromProduct(product, { ...cost, ...extra, ...lot });
    lines.prepend(line);
    flash(line.key);
  };

  /**
   * Producto leído: si ya hay una línea del mismo producto y lote, suma 1 (o agrega el serial); si no,
   * agrega la línea con el lote y el vencimiento del código GS1.
   */
  const addScanned = async (product) => {
    const current = getValues('lines');
    const index = current.findIndex(
      (l) => l.prdId === product.prdId && (!product.lotNumber || !l.lotNumber || sameLot(l.lotNumber, product.lotNumber))
    );
    if (index === -1) {
      await appendProduct(product, {
        lotNumber: product.lotNumber ?? '',
        expiryDate: product.expiryDate ?? '',
        serials: product.serial ? [product.serial] : []
      });
      return;
    }
    const line = current[index];
    const next = { ...line };
    if (product.lotNumber && !line.lotNumber) next.lotNumber = product.lotNumber;
    if (product.expiryDate && !line.expiryDate) next.expiryDate = product.expiryDate;
    if (product.expiryDate && line.expiryDate && line.expiryDate !== product.expiryDate) {
      showError(`El lote ${line.lotNumber} ya tiene vencimiento ${line.expiryDate}; el código dice ${product.expiryDate}. Revísalo.`);
    }
    const quantity = Number.parseInt(line.quantity, 10) || 0;
    if (product.serial) {
      if (!line.serials.includes(product.serial)) next.serials = [...line.serials, product.serial];
      next.quantity = String(Math.max(quantity, next.serials.length));
    } else {
      next.quantity = String(quantity + 1);
    }
    lines.update(index, next);
    flash(line.key);
  };

  const onScan = useCallback(
    async (text) => {
      setScanBusy(true);
      try {
        const { data } = await getProductByBarcodeAPI(text);
        if (!data.tracksStock) {
          scanFeedback(false);
          showError(`${data.name} es un servicio: no se compra para inventario.`);
          return;
        }
        scanFeedback(true);
        await addScanned(data);
      } catch (err) {
        scanFeedback(false);
        const code = err?.response?.data?.data?.code;
        if (err?.response?.status === 404 && code && canAssign) setUnknownScan({ raw: text, code });
        else showError(apiErrorMessage(err, 'No se pudo leer el código.'));
      } finally {
        setScanBusy(false);
        scanner.current?.focus();
      }
    },
    // addScanned usa getValues y el array de líneas, que no cambian de identidad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canAssign]
  );

  /** Lote ya recibido del producto que coincide con el leído sin separadores: se usa como está guardado. */
  const knownLot = async (product, lotNumber) => {
    if (!product.tracksLot || !lotNumber) return null;
    const lots = await productLots(product.prdId ?? product.value);
    return lots.find((l) => lotKey(l.lotNumber) === lotKey(lotNumber)) ?? null;
  };

  /** Lo leído de la factura: encabezado si falta, lo reconocido como líneas y lo demás a revisión. */
  const onInvoiceRead = async (result, mode) => {
    if (result.supId && !getValues('supId')) {
      await loadSuppliers(result.supId).catch(() => {});
      costCache.current = new Map();
      setValue('supId', result.supId, { shouldDirty: true, shouldValidate: true });
    }
    if (result.invoiceNumber && isInvoicePrefixOnly(getValues('invoiceNumber')))
      setValue('invoiceNumber', result.invoiceNumber, { shouldDirty: true, shouldValidate: true });
    const recognized = result.rows.filter((r) => r.mark === READ_MARKS.RECOGNIZED && r.product);
    const toReview = result.rows.filter((r) => !(r.mark === READ_MARKS.RECOGNIZED && r.product));
    const newLines = recognized.map((r) =>
      lineFromReading(r, r.product, {
        quantity: r.quantity,
        unitCost: r.unitCost,
        invoiceUnits: r.source?.invoiceUnits,
        productUnits: r.source?.productUnits,
        lot: r.lot
      })
    );
    if (mode === 'replace') lines.replace(newLines);
    else lines.append(newLines);
    const previous = mode === 'append' ? review : null;
    const summary = countMarks(result.rows);
    setReview({
      printedDate: result.printedDate ?? previous?.printedDate ?? null,
      warnings: [...(previous?.warnings ?? []), ...result.warnings],
      summary: previous ? addCounts(previous.summary, summary) : summary,
      items: [...(previous?.items ?? []), ...toReview.map((row) => ({ key: newLineKey(), row, discarded: false }))]
    });
    if (!result.rows.length) showError('No se leyó ningún producto en la factura.');
  };

  /** Renglón revisado: con el producto elegido y la equivalencia (que convierte el servidor), pasa a las líneas. */
  const acceptReviewed = async (key, product, { invoiceUnits, productUnits }) => {
    const item = review.items.find((i) => i.key === key);
    const row = item.row;
    let converted = { quantity: row.invoice?.quantity ?? null, unitCost: row.invoice?.unitCost ?? null };
    try {
      if (invoiceUnits !== 1 || productUnits !== 1) {
        const { data } = await convertInvoiceUnitsAPI({
          quantity: converted.quantity,
          unitCost: converted.unitCost,
          invoiceUnits,
          productUnits
        });
        converted = data;
      }
      const lot = await knownLot(product, row.lotNumber);
      const line = lineFromReading(row, product, { ...converted, invoiceUnits, productUnits, lot, mark: 'REVIEWED' });
      lines.append(line);
      flash(line.key);
      setReview((current) => ({ ...current, items: current.items.filter((i) => i.key !== key) }));
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo agregar el renglón.'));
    }
  };

  const setDiscarded = (key, discarded) =>
    setReview((current) => ({ ...current, items: current.items.map((i) => (i.key === key ? { ...i, discarded } : i)) }));

  /** "No es este producto": la línea leída vuelve a revisión, con su producto como sugerencia. */
  const returnToReview = (index) => {
    const line = getValues(`lines.${index}`);
    if (!line?.readRow) return;
    lines.remove(index);
    const row = { ...line.readRow, mark: READ_MARKS.SUGGESTED, product: line.readRow.product ?? null };
    setReview((current) => ({
      printedDate: current?.printedDate ?? null,
      warnings: current?.warnings ?? [],
      summary: current?.summary ?? countMarks([]),
      items: [...(current?.items ?? []), { key: newLineKey(), row, discarded: false }]
    }));
  };

  const save = async (values) => {
    const payload = toPayload(values, { canEditPrice });
    if (!values.purId && received) payload.rinId = received.rinId;
    const { data } = await savePurchaseAPI(payload, saveKey.current);
    if (!values.purId) {
      // Creada: los siguientes intentos editan el mismo borrador.
      setValue('purId', data.purId);
      saveKey.current = null;
    }
    return data;
  };

  const submit = (andConfirm) =>
    methods.handleSubmit(async (values) => {
      if (review?.items.some((i) => !i.discarded)) {
        showError(PENDING_REVIEW);
        return;
      }
      if (values.lines.length === 0 && andConfirm) {
        showError('La compra no tiene productos.');
        return;
      }
      setBusy(andConfirm ? 'confirm' : 'save');
      try {
        const saved = await save(values);
        if (andConfirm) {
          const { data } = await confirmPurchaseAPI(saved.purId, confirmKey.current);
          showSuccess(data.message);
        } else {
          showSuccess(saved.message);
        }
        setOpen(false);
        onSaved();
      } catch (err) {
        showError(apiErrorMessage(err, andConfirm ? 'No se pudo confirmar la compra.' : 'No se pudo guardar la compra.'));
        // Un error de confirmación deja el borrador guardado: la lista se refresca detrás.
        if (getValues('purId')) onSaved();
      } finally {
        setBusy(null);
      }
    });

  const close = () => {
    if (!busy) setOpen(false);
  };

  const supplierOption = suppliers.find((s) => s.value === supId) ?? null;
  const lineCount = watchedLines?.length ?? 0;
  const hasPurchaseDiscount = Boolean(amounts?.discount && amounts.discount !== '0.00');
  const hasLineDiscount = Boolean(amounts?.lines?.some((l) => l.discount !== '0.00'));
  const saveLabel = isMobile ? 'Guardar' : 'Guardar borrador';
  const confirmLabel = isMobile ? 'Confirmar' : 'Guardar y confirmar';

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
        {dialogTitle(purId, received)}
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
            {/* Sin envío con Enter: una pistola que escribe en otro campo no debe guardar la compra. */}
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
              {/* Panel de la compra: arriba en el teléfono; a la derecha y siempre a la vista en pantalla ancha. */}
              <Stack spacing={2} sx={{ order: { lg: 2 }, position: { lg: 'sticky' }, top: { lg: 0 }, zIndex: 2 }}>
                <FormSection title="Compra">
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    <Controller
                      name="supId"
                      rules={{ required: 'El proveedor es requerido.' }}
                      render={({ field, fieldState }) => (
                        <Autocomplete
                          options={suppliers}
                          value={supplierOption}
                          onChange={(_e, option) => {
                            if (option?.create) {
                              supplierDialog.current.newItem(newSupplierDraft(option.typed, received));
                              return;
                            }
                            field.onChange(option?.value ?? null);
                            costCache.current = new Map();
                          }}
                          getOptionLabel={(o) => o.label}
                          isOptionEqualToValue={(a, b) => a.value === b.value}
                          // Proveedor nuevo sin salir de la compra: la última opción abre su formulario.
                          filterOptions={(options, params) => {
                            const found = filterSuppliers(options, params);
                            if (!canCreateSupplier) return found;
                            const typed = params.inputValue.trim();
                            return [
                              ...found,
                              { create: true, typed, label: typed ? `Crear proveedor "${typed}"` : 'Crear proveedor nuevo' }
                            ];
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
                            <TextField
                              {...params}
                              label="Proveedor"
                              required
                              error={Boolean(fieldState.error)}
                              helperText={fieldState.error?.message}
                            />
                          )}
                        />
                      )}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3, lg: 6 }}>
                    <Controller
                      name="invoiceNumber"
                      rules={{
                        required: 'Requerido.',
                        maxLength: { value: 40, message: 'Máximo 40.' },
                        pattern: { value: INVOICE, message: 'Letras, números y - / .' },
                        validate: { number: (v) => /\d/.test(v ?? '') || 'Falta el número.' }
                      }}
                      render={({ field, fieldState }) => (
                        <TextField
                          {...field}
                          onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                          fullWidth
                          required
                          label="N.º de factura"
                          placeholder="FV-001"
                          error={Boolean(fieldState.error)}
                          helperText={fieldState.error?.message}
                        />
                      )}
                    />
                    {prefixes.length > 1 && (
                      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.5 }} aria-label="Siglas de este proveedor">
                        {prefixes.map(({ prefix }) => (
                          <Button
                            key={prefix}
                            size="small"
                            variant="outlined"
                            sx={{ minWidth: 0, px: 1 }}
                            onClick={() =>
                              setValue('invoiceNumber', withInvoicePrefix(getValues('invoiceNumber'), prefix), { shouldDirty: true })
                            }
                          >
                            {prefix}
                          </Button>
                        ))}
                      </Stack>
                    )}
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3, lg: 6 }}>
                    {/* Descuento de toda la compra: manual, no baja el IVA (DESGLOSE_DESCUENTO_FECHA_PAGO). */}
                    <PercentField name="discountPercent" label="Dcto. compra" max={99.99} />
                  </Grid>
                  {/* Media fila o la fila completa: vacía, la etiqueta no cabe junto al ícono del calendario. */}
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    {/* Calendario de Dandelion (ui-component/forms): en español y sin fechas futuras. */}
                    <DateField
                      name="invoiceDate"
                      label="Fecha de pago"
                      disableFuture
                      rules={{
                        required: 'Requerida.',
                        validate: { notFuture: (v) => !v || v <= todayDateOnly() || 'No puede ser futura.' }
                      }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12 }}>
                    <Controller
                      name="notes"
                      rules={{ maxLength: { value: 500, message: 'Máximo 500 caracteres.' } }}
                      render={({ field, fieldState }) => (
                        <TextField
                          {...field}
                          fullWidth
                          label="Observaciones"
                          error={Boolean(fieldState.error)}
                          helperText={fieldState.error?.message}
                        />
                      )}
                    />
                  </Grid>
                </FormSection>
                <FormSection title="Agregar producto">
                  {/* Al verificar una factura recibida ya está cargada: sin estos botones, los renglones quedan más cerca. */}
                  {!received && (
                    <Grid size={{ xs: 12 }}>
                      <InvoiceReader supId={supId ?? undefined} hasLines={lineCount > 0} disabled={Boolean(busy)} onRead={onInvoiceRead} />
                    </Grid>
                  )}
                  {!supId && (
                    <Grid size={{ xs: 12 }}>
                      <Alert severity="info">Elige el proveedor primero: así se propone el último costo de cada producto.</Alert>
                    </Grid>
                  )}
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    <BarcodeInput
                      ref={scanner}
                      onScan={onScan}
                      busy={scanBusy}
                      helperText="Pistola: lee y sigue. Cámara: botón de la derecha."
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, lg: 12 }}>
                    <ProductSearch onSelect={(p) => appendProduct(p)} filter={(p) => p.tracksStock} />
                  </Grid>
                </FormSection>
              </Stack>

              <Box sx={{ order: { lg: 1 }, minWidth: 0 }}>
                {review && (
                  <InvoiceReview
                    review={review}
                    onAccept={acceptReviewed}
                    onDiscard={(key) => setDiscarded(key, true)}
                    onRestore={(key) => setDiscarded(key, false)}
                    onClose={() => setReview(null)}
                  />
                )}
                <PurchaseLines
                  onReview={returnToReview}
                  fieldArray={lines}
                  amounts={amounts}
                  lotsByProduct={lotsByProduct}
                  catalogs={catalogs}
                  highlight={highlight}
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
            Subtotal {fMoneyText(amounts?.subtotal ?? '0')}
            {hasPurchaseDiscount && ` · Dcto. compra −${fMoneyText(amounts.discount)}`} · IVA {fMoneyText(amounts?.vat ?? '0')}
          </Typography>
          <Typography variant="h4" component="p">
            Total {fMoneyText(amounts?.total ?? '0')}
          </Typography>
        </Stack>
        {hasPurchaseDiscount && hasLineDiscount && (
          <Typography variant="caption" component="p" color="warning.dark" sx={{ mb: 1 }}>
            Esta compra tiene descuentos por producto y uno de la compra: se aplican los dos.
          </Typography>
        )}
        {/* En móvil, una sola fila (la ✕ cierra): la pantalla queda para las líneas. */}
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', '& > .MuiButton-root': { flex: { xs: 1, sm: 'none' } } }}>
          <Button color="inherit" onClick={close} disabled={Boolean(busy)} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
            Cancelar
          </Button>
          <Button variant="outlined" onClick={submit(false)} disabled={loading || Boolean(busy)}>
            {busy === 'save' ? 'Guardando…' : saveLabel}
          </Button>
          {canConfirm && (
            <Button variant="contained" onClick={submit(true)} disabled={loading || Boolean(busy) || lineCount === 0}>
              {busy === 'confirm' ? 'Confirmando…' : confirmLabel}
            </Button>
          )}
        </Stack>
      </Box>
      {canCreateSupplier && (
        <SupplierDialog
          ref={supplierDialog}
          onCreated={async (newSupId) => {
            // El nuevo queda en la lista y elegido; sin costos anteriores, no hay nada que proponer.
            await loadSuppliers(newSupId).catch(() => {});
            costCache.current = new Map();
            setValue('supId', newSupId, { shouldDirty: true, shouldValidate: true });
          }}
        />
      )}
      <AssignBarcodeDialog
        scan={unknownScan}
        onClose={() => setUnknownScan(null)}
        onAssigned={async (product) => {
          setUnknownScan(null);
          scanFeedback(true);
          showSuccess(`${product.code} agregado con el código ${displayBarcode(product.barcode)}.`);
          await addScanned(product);
        }}
      />
    </Dialog>
  );
});

PurchaseDialog.propTypes = { onSaved: PropTypes.func.isRequired };

export default PurchaseDialog;
