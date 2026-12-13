// Estados de la compra para la pantalla (docs/specs/SPEC_COMPRAS.md). El servidor decide qué acciones
// admite cada estado (`allowedActions`); aquí solo los nombres, colores y pestañas.
export const PURCHASE_STATES = Object.freeze({ DRAFT: 'DRAFT', CONFIRMED: 'CONFIRMED', CANCELLED: 'CANCELLED' });

export const STATE_COLORS = Object.freeze({ DRAFT: 'warning', CONFIRMED: 'success', CANCELLED: 'default' });

export const STATE_TABS = [
  { value: null, label: 'Todas' },
  { value: PURCHASE_STATES.DRAFT, label: 'Borradores' },
  { value: PURCHASE_STATES.CONFIRMED, label: 'Confirmadas' },
  { value: PURCHASE_STATES.CANCELLED, label: 'Anuladas' }
];

export const MONEY = /^\d{1,16}(\.\d{1,2})?$/;
export const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
export const INVOICE = /^[A-Za-z0-9][A-Za-z0-9\-/.]*$/;

// Número de factura que es solo la sigla propuesta ("FEVM-"), o vacío: todavía falta el número.
const ONLY_PREFIX = /^[A-Z]{0,10}-?$/;
export const isInvoicePrefixOnly = (number) => ONLY_PREFIX.test(String(number ?? '').trim());

/** Cambia la sigla del número de factura y conserva el número: "FEM-123" + FAC → "FAC-123". */
export const withInvoicePrefix = (number, prefix) => `${prefix}-${String(number ?? '').trim().replace(/^[A-Z]{1,10}[-\s./]?(?=\d|$)/, '')}`;

/** Descuento de 0 a menos de 100, sobre el texto (DESGLOSE_DESCUENTO_FECHA_PAGO). */
export const isDiscountInRange = (text) => /^\d{1,2}(\.\d{1,2})?$/.test(text);

/** Tarifa entre 0 y 100, sobre el texto (DEC-024). */
export const isRateInRange = (text) => PERCENT.test(text) && (/^\d{1,2}(\.\d{1,2})?$/.test(text) || /^100(\.0{1,2})?$/.test(text));

let lineSeq = 0;
/** Clave local de una línea (para React y para resaltar la última leída). */
export const newLineKey = () => {
  lineSeq += 1;
  return `l${lineSeq}`;
};

/**
 * Marca, laboratorio y registro sanitario que pasan al lote (DESGLOSE_LOTE_MARCA_REGISTRO): los del
 * producto al agregar la línea, o los de un lote ya recibido al elegirlo.
 */
export const identityOf = (source) => ({
  braId: source?.braId ?? null,
  brandName: source?.brandName ?? null,
  labId: source?.labId ?? null,
  laboratoryName: source?.laboratoryName ?? null,
  sanitaryRegistration: source?.sanitaryRegistration ?? ''
});

/** Línea nueva a partir de un producto (del buscador o del lector). */
export const lineFromProduct = (product, extra = {}) => ({
  key: newLineKey(),
  prdId: product.prdId ?? product.value,
  code: product.code,
  name: product.name,
  tracksLot: Boolean(product.tracksLot),
  tracksExpiry: Boolean(product.tracksExpiry),
  usesSerial: Boolean(product.usesSerial),
  quantity: '1',
  // Costo sin IVA en 0 por defecto: se cambia al digitar (DecimalField selecciona el 0 al entrar).
  unitCost: '0',
  discountPercent: '',
  vatRate: '0',
  lotNumber: '',
  expiryDate: '',
  ...identityOf(product),
  serials: [],
  // Precio de venta (SPEC_PRECIO_GANANCIA): el actual del producto y el nuevo (vacío = no cambia).
  currentSalePrice: product.salePrice ?? null,
  currentProfitPercent: product.profitPercent ?? null,
  newSalePrice: '',
  newProfitPercent: '',
  priceDriver: '',
  ...extra
});

/** Marcas del lector de facturas (DESGLOSE_LECTURA_FOTO): reconocido, sugerido o sin producto. */
export const READ_MARKS = Object.freeze({ RECOGNIZED: 'RECOGNIZED', SUGGESTED: 'SUGGESTED', NONE: 'NONE' });

/** Lote para comparar: sin guiones, espacios, barras ni puntos (como el servidor). */
export const lotKey = (lot) =>
  String(lot ?? '')
    .toUpperCase()
    .replace(/[\s\-/.]/g, '');

/**
 * Línea a partir de un renglón leído de la factura y su producto (el reconocido o el que eligió el
 * usuario). Cantidad y costo, los de la factura (ya convertidos con la equivalencia); lote y vencimiento,
 * los leídos o los del lote ya recibido (`lot`, con su marca y registro). Guarda el renglón original
 * (`readRow`) para devolverlo a revisión, y su origen (`source`) para la memoria del proveedor.
 */
export const lineFromReading = (row, product, { quantity, unitCost, invoiceUnits = 1, productUnits = 1, lot = null, mark } = {}) =>
  lineFromProduct(product, {
    quantity: quantity === null || quantity === undefined ? '' : String(quantity),
    unitCost: unitCost ?? '',
    discountPercent: row.discountPercent && row.discountPercent !== '0.00' ? row.discountPercent : '',
    vatRate: row.vatRate ?? '0',
    lotNumber: product.tracksLot ? (lot?.lotNumber ?? row.lotNumber ?? '') : '',
    expiryDate: product.tracksExpiry ? (lot?.expiryDate ?? row.expiryDate ?? '') : '',
    ...(lot ? identityOf(lot) : {}),
    readMark: mark ?? row.mark,
    readText: row.description || row.text,
    readWarnings: row.warnings ?? [],
    readRow: row,
    source: row.source?.key ? { ...row.source, invoiceUnits, productUnits } : null
  });

/** Del detalle del servidor al formulario. */
export const lineFromDetail = (line) => ({
  key: newLineKey(),
  prdId: line.prdId,
  code: line.productCode,
  name: line.productName,
  tracksLot: line.tracksLot,
  tracksExpiry: line.tracksExpiry,
  usesSerial: line.usesSerial,
  quantity: String(line.quantity),
  unitCost: line.unitCost,
  discountPercent: line.discountPercent === '0.00' ? '' : (line.discountPercent ?? ''),
  vatRate: line.vatRate,
  lotNumber: line.lotNumber ?? '',
  expiryDate: line.expiryDate ?? '',
  ...identityOf(line),
  serials: line.serials ?? [],
  currentSalePrice: line.currentSalePrice,
  currentProfitPercent: line.currentProfitPercent,
  newSalePrice: line.newSalePrice ?? '',
  newProfitPercent: line.newProfitPercent ?? '',
  priceDriver: ''
});

/**
 * Del formulario al cuerpo de save_purchase. El precio nuevo solo va con el permiso: sin él, el servidor
 * conserva el que el borrador ya tenía.
 */
export const toPayload = (values, { canEditPrice = false } = {}) => ({
  purId: values.purId || 0,
  supId: values.supId,
  invoiceNumber: values.invoiceNumber.trim().toUpperCase(),
  invoiceDate: values.invoiceDate,
  discountPercent: String(values.discountPercent ?? '').trim() || '0',
  notes: values.notes.trim() || null,
  lines: values.lines.map((line) => ({
    prdId: line.prdId,
    quantity: Number.parseInt(line.quantity, 10),
    unitCost: String(line.unitCost).trim(),
    discountPercent: String(line.discountPercent ?? '').trim() || '0',
    vatRate: String(line.vatRate).trim() || '0',
    lotNumber: line.tracksLot ? line.lotNumber.trim().toUpperCase() || null : null,
    expiryDate: line.tracksExpiry ? line.expiryDate || null : null,
    braId: line.tracksLot ? line.braId || null : null,
    labId: line.tracksLot ? line.labId || null : null,
    sanitaryRegistration: line.tracksLot ? line.sanitaryRegistration.trim().toUpperCase() || null : null,
    serials: line.usesSerial ? line.serials : [],
    // Memoria del proveedor (DESGLOSE_LECTURA_FOTO): solo las líneas que vienen de la factura.
    ...(line.source?.key ? { source: line.source } : {}),
    ...(canEditPrice ? { newSalePrice: line.newSalePrice || null, newProfitPercent: line.newSalePrice ? line.newProfitPercent || null : null } : {})
  }))
});
