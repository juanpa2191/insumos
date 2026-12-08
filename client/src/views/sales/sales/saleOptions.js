// Estados de la venta y forma de sus líneas en el formulario (docs/specs/SPEC_VENTAS.md). El servidor
// decide qué acciones admite cada estado (`allowedActions`) y vuelve a aplicar todas las reglas.
export const SALE_STATES = Object.freeze({ DRAFT: 'DRAFT', DISPATCHED: 'DISPATCHED', CANCELLED: 'CANCELLED' });

export const STATE_COLORS = Object.freeze({ DRAFT: 'warning', DISPATCHED: 'success', CANCELLED: 'default' });

export const STATE_TABS = [
  { value: null, label: 'Todas' },
  { value: SALE_STATES.DRAFT, label: 'Borradores' },
  { value: SALE_STATES.DISPATCHED, label: 'Despachadas' },
  { value: SALE_STATES.CANCELLED, label: 'Anuladas' }
];

/** Color del aviso de vencimiento del lote (como en existencias). */
export const EXPIRY_COLORS = Object.freeze({ EXPIRED: 'error', EXPIRING: 'warning', OK: 'success', NO_EXPIRY: 'default' });

export const MONEY = /^\d{1,16}(\.\d{1,2})?$/;

let lineSeq = 0;
/** Clave local de una línea (para React y para resaltar la última agregada). */
export const newLineKey = () => {
  lineSeq += 1;
  return `s${lineSeq}`;
};

/** Línea nueva a partir del producto de get_available_lots y del lote elegido (null en un servicio). */
export const lineFromProduct = (product, lot, extra = {}) => ({
  key: newLineKey(),
  prdId: product.prdId,
  code: product.code,
  name: product.name,
  tracksStock: product.tracksStock,
  usesSerial: product.usesSerial,
  lotId: lot?.lotId ?? null,
  lotNumber: lot?.lotNumber ?? null,
  expiryDate: lot?.expiryDate ?? null,
  quantity: '1',
  unitPrice: product.salePrice ?? '',
  serIds: [],
  // Precio de venta (SPEC_PRECIO_GANANCIA): el precio manda hasta que se escriba el porcentaje.
  currentSalePrice: product.salePrice ?? null,
  profitPercent: '',
  priceDriver: 'price',
  updateProductPrice: false,
  ...extra
});

/** Del detalle del servidor al formulario. */
export const lineFromDetail = (line) => ({
  key: newLineKey(),
  prdId: line.prdId,
  code: line.productCode,
  name: line.productName,
  tracksStock: line.tracksStock,
  usesSerial: line.usesSerial,
  lotId: line.lotId,
  lotNumber: line.lotNumber,
  expiryDate: line.expiryDate,
  quantity: String(line.quantity),
  unitPrice: line.unitPrice,
  serIds: line.serIds ?? [],
  currentSalePrice: line.currentSalePrice,
  profitPercent: line.profitPercent ?? '',
  priceDriver: 'price',
  updateProductPrice: Boolean(line.updateProductPrice)
});

/** Cantidad entera de la línea, o 0 si no es válida. */
export const quantityOf = (line) => (/^\d{1,7}$/.test(String(line.quantity)) ? Number.parseInt(line.quantity, 10) : 0);

/** Del formulario al cuerpo de save_sale. La casilla y el porcentaje solo van con admin.products.editPrice. */
/** Unidades que las líneas (menos la indicada) ya toman de cada lote, por id de lote. */
export const takenByLot = (lines, exceptIndex = -1) => {
  const taken = new Map();
  lines.forEach((line, i) => {
    if (i === exceptIndex || !line.lotId) return;
    taken.set(Number(line.lotId), (taken.get(Number(line.lotId)) ?? 0) + quantityOf(line));
  });
  return taken;
};

export const toPayload = (values, { canEditPrice = false } = {}) => ({
  salId: values.salId || 0,
  cusId: values.cusId,
  cadId: values.cadId,
  saleDate: values.saleDate,
  notes: values.notes.trim() || null,
  lines: values.lines.map((line) => ({
    prdId: line.prdId,
    lotId: line.tracksStock ? line.lotId || null : null,
    quantity: Number.parseInt(line.quantity, 10),
    unitPrice: String(line.unitPrice).trim(),
    serIds: line.usesSerial ? line.serIds : [],
    ...(canEditPrice ? { updateProductPrice: Boolean(line.updateProductPrice), profitPercent: line.profitPercent || null } : {})
  }))
});

/**
 * Reparte una cantidad entre los lotes vendibles en orden FEFO (SPEC_VENTAS, decisión 3), descontando
 * lo que otras líneas ya toman de cada lote. Devuelve [{ lot, quantity }] y lo que no alcanzó.
 * @param {object[]} lots   Lotes de get_available_lots (ya en orden FEFO).
 * @param {Map} taken       lotId → unidades que ya toman las demás líneas.
 * @param {number} wanted   Cantidad pedida.
 * @param {number|null} firstLotId  Lote que se usa primero (el elegido en la línea), si es vendible.
 */
export const allocateFefo = (lots, taken, wanted, firstLotId = null) => {
  const sellable = lots.filter((l) => l.sellable);
  const ordered = firstLotId ? [...sellable.filter((l) => l.lotId === firstLotId), ...sellable.filter((l) => l.lotId !== firstLotId)] : sellable;
  const parts = [];
  let missing = wanted;
  for (const lot of ordered) {
    if (missing <= 0) break;
    const free = lot.stock - (taken.get(lot.lotId) ?? 0);
    if (free <= 0) continue;
    const quantity = Math.min(free, missing);
    parts.push({ lot, quantity });
    missing -= quantity;
  }
  return { parts, missing };
};
