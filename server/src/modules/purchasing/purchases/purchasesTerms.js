// Reglas puras de la compra (docs/specs/SPEC_COMPRAS.md): estados, transiciones, qué admite cada
// estado, líneas y totales. Sin Prisma ni BD: las prueba purchasesTerms.test.js sin mocks
// (WORKFLOW_STANDARD, STATE_MACHINE). Nada fuera de TRANSITIONS cambia pur_state.
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { productTypeById } from "../../../common/constants/productTypes.constants.js";
import {
  discountedLineAmounts,
  isDiscountPercentInRange,
  isProfitPercentInRange,
  isRateInRange,
  moneyText,
  percentText,
  sumMoney,
  toMoney,
  toPercent,
  toPesos,
} from "../../../common/utils/money.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";
import { assertSinglePricePerProduct, hasValue, PRICE_MESSAGES } from "../../admin/products/productPricing.js";

const P = PERMISSIONS.purchasing.purchases;

export const STATES = Object.freeze({ DRAFT: "DRAFT", CONFIRMED: "CONFIRMED", CANCELLED: "CANCELLED" });

export const STATE_NAMES = Object.freeze({ DRAFT: "Borrador", CONFIRMED: "Confirmada", CANCELLED: "Anulada" });

export const TRANSITIONS = Object.freeze({
  confirm: Object.freeze({ from: [STATES.DRAFT], to: STATES.CONFIRMED, permission: P.confirm, verb: "confirmar" }),
  cancel: Object.freeze({ from: [STATES.CONFIRMED], to: STATES.CANCELLED, permission: P.cancel, requiresReason: true, verb: "anular" }),
});

/** Qué escrituras admite cada estado (la consulta nunca se bloquea por estado). */
export const STATE_ALLOWS = Object.freeze({
  [STATES.DRAFT]: Object.freeze(["edit", "delete", "confirm"]),
  [STATES.CONFIRMED]: Object.freeze(["cancel"]),
  [STATES.CANCELLED]: Object.freeze([]),
});

const ACTION_VERBS = Object.freeze({ edit: "editar", delete: "eliminar", confirm: "confirmar", cancel: "anular" });

export const ACTION_NAMES = Object.freeze({ confirm: "Confirmó", cancel: "Anuló" });

export const MAX_LINES = 200;
export const MAX_SERIALS_PER_LINE = 500;

export const MESSAGES = Object.freeze({
  notFound: "No se encontró la compra.",
  created: "Compra guardada como borrador.",
  updated: "Borrador actualizado.",
  deleted: "Borrador eliminado.",
  duplicateInvoice: "Esa factura de ese proveedor ya está registrada.",
  supplierUnavailable: "El proveedor seleccionado no está disponible. Elige otro.",
  futureInvoiceDate: "La fecha de pago no puede ser futura.",
  purchaseDiscountRange: "El descuento de la compra debe ser menor que 100 %.",
  noLines: "La compra no tiene productos.",
  tooManyLines: `Una compra admite hasta ${MAX_LINES} líneas.`,
  changedWhileLocking: "La compra cambió mientras se procesaba. Intenta de nuevo.",
  reasonRequired: "Elige el motivo de la anulación.",
  observationRequired: "Explica el motivo de la anulación.",
});

const badRequest = (message) => httpError(400, message);
const conflict = (message) => httpError(409, message);

/** Número visible de la compra: C-000123. */
export const purchaseNumber = (purId) => `C-${String(purId).padStart(6, "0")}`;

/** "C-000123", "c-123" o "123" → 123; null si no es un número de compra. */
export const parsePurchaseNumber = (text) => {
  const match = /^\s*(?:C-?)?0*(\d{1,9})\s*$/i.exec(String(text ?? ""));
  return match ? Number.parseInt(match[1], 10) : null;
};

/**
 * Verifica que la transición exista desde el estado actual y devuelve la regla. 409 si ya está en el
 * destino ("La compra ya está confirmada.") o si el estado no la admite.
 */
export const assertTransition = (name, current) => {
  const rule = TRANSITIONS[name];
  if (!rule) throw conflict(`La acción ${name} no existe.`);
  if (rule.from.includes(current)) return rule;
  const stateName = STATE_NAMES[current]?.toLowerCase() ?? current;
  if (current === rule.to) throw conflict(`La compra ya está ${stateName}.`);
  throw conflict(`No se puede ${rule.verb} una compra ${stateName}.`);
};

/** 409 si el estado no admite la escritura ("Una compra confirmada no se puede editar."). */
export const assertStateAllows = (state, action) => {
  if (STATE_ALLOWS[state]?.includes(action)) return;
  throw conflict(`Una compra ${STATE_NAMES[state]?.toLowerCase() ?? state} no se puede ${ACTION_VERBS[action] ?? action}.`);
};

/** Fila del historial, verificada contra la tabla de transiciones. */
export const historyRow = ({ purId, action, from, ctx, trrId = null, observation = null }) => {
  const rule = assertTransition(action, from);
  return {
    pur_id: purId,
    psh_action: action,
    psh_from_state: from,
    psh_to_state: rule.to,
    trr_id: trrId,
    psh_observation: observation || null,
    psh_create_by: ctx.useId,
  };
};

/** Fecha de hoy en UTC como "AAAA-MM-DD" (DEC-009). */
export const todayText = (now = new Date()) => now.toISOString().slice(0, 10);

/** "AAAA-MM-DD" → Date a medianoche UTC, para columnas DATE. */
export const toDateValue = (text) => (text ? new Date(`${text}T00:00:00.000Z`) : null);

/** Date de una columna DATE → "AAAA-MM-DD". */
export const dateText = (value) => (value ? value.toISOString().slice(0, 10) : null);

/** Porcentaje de descuento enviado: vacío = 0. */
const discountOf = (value) => (hasValue(value) ? String(value) : "0");

/**
 * Encabezado normalizado. pur_invoice_date es la fecha de pago (DESGLOSE_DESCUENTO_FECHA_PAGO): no
 * puede ser futura. El descuento de la compra va de 0 a menos de 100 %.
 */
export const resolveHeader = (input, now = new Date()) => {
  if (input.invoiceDate > todayText(now)) throw badRequest(MESSAGES.futureInvoiceDate);
  const discountPercent = discountOf(input.discountPercent);
  if (!isDiscountPercentInRange(discountPercent)) throw badRequest(MESSAGES.purchaseDiscountRange);
  return {
    sup_id: input.supId,
    pur_invoice_number: input.invoiceNumber,
    pur_invoice_date: toDateValue(input.invoiceDate),
    pur_discount_percent: toPercent(discountPercent),
    pur_notes: input.notes || null,
  };
};

/**
 * Importes de las líneas con los dos descuentos (DESGLOSE_DESCUENTO_FECHA_PAGO, "Decisiones"): el del
 * producto baja la base del IVA; el de la compra se aplica a cada producto (su subtotal × %), redondeado a
 * pesos enteros y sin pasar del subtotal, y no baja el IVA. El de toda la compra es la suma de los de cada producto
 * (FRE 72397: 14.537,60 → 14.538 y 3.262 → 17.800). Costo neto = (subtotal − descuento de la compra de la línea)
 * / cantidad. Una cantidad 0 (vista previa) deja el costo neto vacío.
 * @param {{ quantity: number, unitCost: string, discountPercent?: string, vatRate?: string }[]} lines
 */
const amountsOf = (lines, purchaseDiscountPercent) => {
  const percent = toPercent(discountOf(purchaseDiscountPercent));
  return lines.map((line) => {
    const row = discountedLineAmounts(line.quantity, line.unitCost, discountOf(line.discountPercent), line.vatRate ?? "0");
    const rounded = toPesos(row.subtotal.times(percent).dividedBy(100));
    const purchaseDiscount = rounded.greaterThan(row.subtotal) ? row.subtotal : rounded;
    const quantity = line.quantity;
    return {
      ...row,
      purchaseDiscount,
      total: row.subtotal.minus(purchaseDiscount).plus(row.vat),
      netUnitCost: quantity > 0 ? toMoney(row.subtotal.minus(purchaseDiscount).dividedBy(quantity)) : null,
    };
  });
};

const productLabel = (product) => product.prd_code;

/**
 * Precio y porcentaje nuevos de la línea, que pasan al producto al confirmar (SPEC_PRECIO_GANANCIA).
 * Sin precio no hay porcentaje; el porcentaje, en [−99,99, 999,99].
 */
const resolveNewPrice = (line, product) => {
  const newSalePrice = hasValue(line.newSalePrice) ? toMoney(line.newSalePrice) : null;
  const newProfitPercent = hasValue(line.newProfitPercent) ? toPercent(line.newProfitPercent) : null;
  if (newProfitPercent !== null && newSalePrice === null) throw badRequest(PRICE_MESSAGES.percentWithoutPrice(productLabel(product)));
  if (newProfitPercent !== null && !isProfitPercentInRange(newProfitPercent)) throw badRequest(PRICE_MESSAGES.percentRange(productLabel(product)));
  return { newSalePrice, newProfitPercent };
};

/** ¿Alguna línea trae precio o porcentaje nuevos? (exige admin.products.editPrice). */
export const linesSetPrices = (lines) => (lines ?? []).some((l) => hasValue(l.newSalePrice) || hasValue(l.newProfitPercent));

/** Un dato de la línea sin enviar (undefined) toma el del producto; enviado vacío, queda vacío. */
const proposed = (value, productValue) => (value === undefined ? (productValue ?? null) : value || null);

/**
 * Marca, laboratorio y registro sanitario que pasan al lote (DESGLOSE_LOTE_MARCA_REGISTRO). Solo si el
 * producto maneja lote; si no, vacíos (como pul_lot_number) y se leen del producto.
 */
export const lineIdentity = (line, product) => {
  if (!product.prd_tracks_lot) return { bra_id: null, lab_id: null, pul_sanitary_registration: null };
  return {
    bra_id: proposed(line.braId, product.bra_id),
    lab_id: proposed(line.labId, product.lab_id),
    pul_sanitary_registration: proposed(line.sanitaryRegistration, product.prd_sanitary_registration),
  };
};

/**
 * Normaliza las líneas contra los productos (leídos bajo bloqueo) y calcula los importes.
 * @param {object[]} lines    Líneas del body, ya validadas en forma.
 * @param {Map} productsById  prd_id → { prd_id, prd_code, prd_name, pty_id, prd_tracks_lot, prd_tracks_expiry, bra_id, lab_id, prd_sanitary_registration }
 * @param {Decimal|string} purchaseDiscountPercent  pur_discount_percent del encabezado ya resuelto.
 * @returns {{ lines: {data: object, serials: string[]}[], totals: {pur_subtotal, pur_discount, pur_vat, pur_total} }}
 */
export const resolveLines = (lines, productsById, purchaseDiscountPercent = "0") => {
  const list = lines ?? [];
  if (list.length > MAX_LINES) throw badRequest(MESSAGES.tooManyLines);
  const seenSerials = new Set();
  for (const line of list) {
    if (!isDiscountPercentInRange(discountOf(line.discountPercent))) throw badRequest(`El descuento de ${productLabel(productsById.get(line.prdId))} debe ser menor que 100 %.`);
  }
  const amounts = amountsOf(list, purchaseDiscountPercent);

  const resolved = list.map((line, index) => {
    const product = productsById.get(line.prdId);
    const type = productTypeById(product.pty_id);
    if (!type?.tracksStock) throw badRequest(`${product.prd_name} es un servicio: no se compra para inventario.`);
    if (!isRateInRange(line.vatRate ?? "0")) throw badRequest(`La tarifa de IVA de ${productLabel(product)} debe estar entre 0 y 100.`);

    const serials = [...(line.serials ?? [])].filter(Boolean);
    if (serials.length && !type.usesSerial) throw badRequest(`${productLabel(product)} no maneja seriales.`);
    if (serials.length > line.quantity) throw badRequest(`${productLabel(product)} tiene más seriales que unidades.`);
    for (const serial of serials) {
      const key = `${product.prd_id}-${serial}`;
      if (seenSerials.has(key)) throw badRequest(`El serial ${serial} de ${productLabel(product)} está repetido en la compra.`);
      seenSerials.add(key);
    }

    const { discount, subtotal, vat, purchaseDiscount, total, netUnitCost } = amounts[index];
    const { newSalePrice, newProfitPercent } = resolveNewPrice(line, product);
    return {
      serials,
      data: {
        pul_order: index + 1,
        prd_id: product.prd_id,
        pul_quantity: line.quantity,
        pul_unit_cost: toMoney(line.unitCost),
        pul_discount_percent: toPercent(discountOf(line.discountPercent)),
        pul_discount: discount,
        pul_vat_rate: toPercent(line.vatRate ?? "0"),
        pul_subtotal: subtotal,
        pul_purchase_discount: purchaseDiscount,
        pul_vat: vat,
        pul_total: total,
        pul_net_unit_cost: netUnitCost,
        pul_lot_number: product.prd_tracks_lot ? line.lotNumber || null : null,
        pul_expiry_date: product.prd_tracks_expiry ? toDateValue(line.expiryDate || null) : null,
        ...lineIdentity(line, product),
        pul_new_sale_price: newSalePrice,
        pul_new_profit_percent: newProfitPercent,
      },
    };
  });

  assertSinglePricePerProduct(
    resolved
      .filter((l) => l.data.pul_new_sale_price !== null)
      .map((l) => ({ prdId: l.data.prd_id, code: productLabel(productsById.get(l.data.prd_id)), price: l.data.pul_new_sale_price }))
  );

  return { lines: resolved, totals: totalsOf(resolved.map((l) => l.data)) };
};

/**
 * Importes de líneas sin guardar (vista previa mientras se digita): la misma regla de redondeo que al
 * guardar (DEC-024: el cliente no calcula importes). Un porcentaje fuera de rango cuenta como 0 (el
 * guardado lo rechaza). Devuelve texto.
 */
export const previewAmounts = (lines, discountPercent = "0") => {
  const inRange = (value) => (isDiscountPercentInRange(discountOf(value)) ? discountOf(value) : "0");
  const list = (lines ?? []).map((line) => ({ ...line, discountPercent: inRange(line.discountPercent) }));
  const rows = amountsOf(list, inRange(discountPercent)).map((a) => ({
    pul_discount: a.discount,
    pul_subtotal: a.subtotal,
    pul_purchase_discount: a.purchaseDiscount,
    pul_vat: a.vat,
    pul_total: a.total,
    netUnitCost: a.netUnitCost,
  }));
  const totals = totalsOf(rows);
  return {
    lines: rows.map((r) => ({
      discount: moneyText(r.pul_discount),
      subtotal: moneyText(r.pul_subtotal),
      purchaseDiscount: moneyText(r.pul_purchase_discount),
      vat: moneyText(r.pul_vat),
      total: moneyText(r.pul_total),
      netUnitCost: moneyText(r.netUnitCost),
    })),
    subtotal: moneyText(totals.pur_subtotal),
    discount: moneyText(totals.pur_discount),
    vat: moneyText(totals.pur_vat),
    total: moneyText(totals.pur_total),
  };
};

/** Totales de la compra: suma de las líneas ya redondeadas (INV-I5). */
export const totalsOf = (lineRows) => ({
  pur_subtotal: sumMoney(lineRows.map((l) => l.pul_subtotal)),
  pur_discount: sumMoney(lineRows.map((l) => l.pul_purchase_discount ?? 0)),
  pur_vat: sumMoney(lineRows.map((l) => l.pul_vat)),
  pur_total: sumMoney(lineRows.map((l) => l.pul_total)),
});

/**
 * Guardas de la confirmación sobre las líneas guardadas: al menos una, y lote y vencimiento según
 * lo que maneja hoy cada producto.
 */
export const assertReadyToConfirm = (lineRows, productsById) => {
  if (lineRows.length === 0) throw badRequest(MESSAGES.noLines);
  for (const line of lineRows) {
    const product = productsById.get(line.prd_id);
    const type = productTypeById(product.pty_id);
    if (!type?.tracksStock) throw badRequest(`${product.prd_name} es un servicio: no se compra para inventario.`);
    if (product.prd_tracks_lot && !line.pul_lot_number) throw badRequest(`Indica el lote de ${productLabel(product)}.`);
    if (product.prd_tracks_expiry && !line.pul_expiry_date) throw badRequest(`Indica el vencimiento de ${productLabel(product)} (lote ${line.pul_lot_number}).`);
    const serials = line.tbl_purchase_line_serials ?? [];
    if (serials.length && !type.usesSerial) throw badRequest(`${productLabel(product)} no maneja seriales.`);
  }
};

/** Texto de las líneas para la bitácora: "1. 35 × 10 @ 1200.00 IVA 0.00% [dcto 5.00%] lote L1 vence 2027-01-31 [S1, S2]" unidas con " | ". */
export const linesText = (lineRows, productsById) =>
  lineRows
    .map((line) => {
      const code = productsById.get(line.prd_id)?.prd_code ?? `#${line.prd_id}`;
      const parts = [`${line.pul_order}. ${code} × ${line.pul_quantity} @ ${moneyText(line.pul_unit_cost)} IVA ${percentText(line.pul_vat_rate)}%`];
      if (line.pul_discount_percent && !toPercent(line.pul_discount_percent).isZero()) parts.push(`dcto ${percentText(line.pul_discount_percent)}%`);
      if (line.pul_lot_number) parts.push(`lote ${line.pul_lot_number}`);
      if (line.pul_expiry_date) parts.push(`vence ${dateText(line.pul_expiry_date)}`);
      if (line.bra_id) parts.push(`marca #${line.bra_id}`);
      if (line.lab_id) parts.push(`laboratorio #${line.lab_id}`);
      if (line.pul_sanitary_registration) parts.push(`registro ${line.pul_sanitary_registration}`);
      const serials = line.serials ?? (line.tbl_purchase_line_serials ?? []).map((s) => s.pls_serial);
      if (serials.length) parts.push(`[${serials.join(", ")}]`);
      if (line.pul_new_sale_price !== null && line.pul_new_sale_price !== undefined) {
        const percent = line.pul_new_profit_percent === null || line.pul_new_profit_percent === undefined ? "" : ` (${percentText(line.pul_new_profit_percent)}%)`;
        parts.push(`precio nuevo ${moneyText(line.pul_new_sale_price)}${percent}`);
      }
      return parts.join(" ");
    })
    .join(" | ");
