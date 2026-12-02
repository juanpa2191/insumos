// Reglas puras de la venta (docs/specs/SPEC_VENTAS.md): estados, transiciones, qué admite cada
// estado, líneas, totales y guardas del despacho. Sin Prisma ni BD: las prueba salesTerms.test.js sin
// mocks (WORKFLOW_STANDARD, STATE_MACHINE). Nada fuera de TRANSITIONS cambia sal_state.
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { productTypeById } from "../../../common/constants/productTypes.constants.js";
import { isProfitPercentInRange, lineAmounts, moneyText, percentText, sumMoney, toMoney, toPercent } from "../../../common/utils/money.utils.js";
import { httpError } from "../../../common/utils/httpError.utils.js";
import { assertSinglePricePerProduct, hasValue, PRICE_MESSAGES } from "../../admin/products/productPricing.js";

const P = PERMISSIONS.sales.sales;

export const STATES = Object.freeze({ DRAFT: "DRAFT", DISPATCHED: "DISPATCHED", CANCELLED: "CANCELLED" });

export const STATE_NAMES = Object.freeze({ DRAFT: "Borrador", DISPATCHED: "Despachada", CANCELLED: "Anulada" });

export const TRANSITIONS = Object.freeze({
  dispatch: Object.freeze({ from: [STATES.DRAFT], to: STATES.DISPATCHED, permission: P.dispatch, verb: "despachar" }),
  cancel: Object.freeze({ from: [STATES.DISPATCHED], to: STATES.CANCELLED, permission: P.cancel, requiresReason: true, verb: "anular" }),
});

/** Qué escrituras admite cada estado (la consulta nunca se bloquea por estado). */
export const STATE_ALLOWS = Object.freeze({
  [STATES.DRAFT]: Object.freeze(["edit", "delete", "dispatch"]),
  [STATES.DISPATCHED]: Object.freeze(["cancel"]),
  [STATES.CANCELLED]: Object.freeze([]),
});

const ACTION_VERBS = Object.freeze({ edit: "editar", delete: "eliminar", dispatch: "despachar", cancel: "anular" });

export const ACTION_NAMES = Object.freeze({ dispatch: "Despachó", cancel: "Anuló" });

export const MAX_LINES = 200;
export const MAX_SERIALS_PER_LINE = 500;

/**
 * Tarifa de IVA de la venta: hoy siempre 0, porque el emisor es "no declarante de IVA" (SPEC_VENTAS,
 * decisión 5). Las columnas quedan listas para la factura electrónica.
 */
export const SALE_VAT_RATE = "0";

export const MESSAGES = Object.freeze({
  notFound: "No se encontró la venta.",
  created: "Venta guardada como borrador.",
  updated: "Borrador actualizado.",
  deleted: "Borrador eliminado.",
  customerUnavailable: "El cliente seleccionado no está disponible. Elige otro.",
  addressUnavailable: "La dirección de entrega no es del cliente o ya no está disponible. Elige otra.",
  futureDate: "La fecha de la venta no puede ser futura.",
  noLines: "La venta no tiene productos.",
  tooManyLines: `Una venta admite hasta ${MAX_LINES} líneas.`,
  changedWhileLocking: "La venta cambió mientras se procesaba. Intenta de nuevo.",
  reasonRequired: "Elige el motivo de la anulación.",
  observationRequired: "Explica el motivo de la anulación.",
});

const badRequest = (message) => httpError(400, message);
const conflict = (message) => httpError(409, message);

/** Número visible de la venta: V-000123 (no es el consecutivo de la cuenta de cobro). */
export const saleNumber = (salId) => `V-${String(salId).padStart(6, "0")}`;

/** "V-000123", "v-123" o "123" → 123; null si no es un número de venta. */
export const parseSaleNumber = (text) => {
  const match = /^\s*(?:V-?)?0*(\d{1,9})\s*$/i.exec(String(text ?? ""));
  return match ? Number.parseInt(match[1], 10) : null;
};

/**
 * Verifica que la transición exista desde el estado actual y devuelve la regla. 409 si ya está en el
 * destino ("La venta ya está despachada.") o si el estado no la admite.
 */
export const assertTransition = (name, current) => {
  const rule = TRANSITIONS[name];
  if (!rule) throw conflict(`La acción ${name} no existe.`);
  if (rule.from.includes(current)) return rule;
  const stateName = STATE_NAMES[current]?.toLowerCase() ?? current;
  if (current === rule.to) throw conflict(`La venta ya está ${stateName}.`);
  throw conflict(`No se puede ${rule.verb} una venta ${stateName}.`);
};

/** 409 si el estado no admite la escritura ("Una venta despachada no se puede editar."). */
export const assertStateAllows = (state, action) => {
  if (STATE_ALLOWS[state]?.includes(action)) return;
  throw conflict(`Una venta ${STATE_NAMES[state]?.toLowerCase() ?? state} no se puede ${ACTION_VERBS[action] ?? action}.`);
};

/** Fila del historial, verificada contra la tabla de transiciones. */
export const historyRow = ({ salId, action, from, ctx, trrId = null, observation = null }) => {
  const rule = assertTransition(action, from);
  return {
    sal_id: salId,
    ssh_action: action,
    ssh_from_state: from,
    ssh_to_state: rule.to,
    trr_id: trrId,
    ssh_observation: observation || null,
    ssh_create_by: ctx.useId,
  };
};

/** Fecha de hoy en UTC como "AAAA-MM-DD" (DEC-009). */
export const todayText = (now = new Date()) => now.toISOString().slice(0, 10);

/** "AAAA-MM-DD" → Date a medianoche UTC, para columnas DATE. */
export const toDateValue = (text) => (text ? new Date(`${text}T00:00:00.000Z`) : null);

/** Date de una columna DATE → "AAAA-MM-DD". */
export const dateText = (value) => (value ? value.toISOString().slice(0, 10) : null);

/** Encabezado normalizado. La fecha de la venta no puede ser futura. */
export const resolveHeader = (input, now = new Date()) => {
  if (input.saleDate > todayText(now)) throw badRequest(MESSAGES.futureDate);
  return {
    cus_id: input.cusId,
    cad_id: input.cadId,
    sal_date: toDateValue(input.saleDate),
    sal_notes: input.notes || null,
  };
};

/** Etiqueta del lote para los mensajes: "del lote L1 de 35" o "del producto 35" (producto sin lote). */
export const lotLabel = (lot, product) => (lot?.lot_number ? `del lote ${lot.lot_number} de ${product.prd_code}` : `del producto ${product.prd_code}`);

const tracksStock = (product) => Boolean(productTypeById(product.pty_id)?.tracksStock);

/**
 * Une las líneas del mismo producto y el mismo lote (SPEC_VENTAS, "Líneas"): suma las cantidades,
 * conserva el precio de la primera y junta los seriales. Las líneas sin lote (servicios, o productos
 * cuyo lote aún no se eligió) no se unen.
 */
export const mergeLines = (lines) => {
  const merged = [];
  const byKey = new Map();
  for (const line of lines ?? []) {
    const key = line.lotId ? `${line.prdId}-${line.lotId}` : null;
    const existing = key ? byKey.get(key) : null;
    if (existing) {
      existing.quantity += line.quantity;
      existing.serIds = [...new Set([...existing.serIds, ...(line.serIds ?? [])])];
      continue;
    }
    const copy = { ...line, serIds: [...new Set(line.serIds ?? [])] };
    merged.push(copy);
    if (key) byKey.set(key, copy);
  }
  return merged;
};

/** ¿Alguna línea marca "Actualizar el precio del producto"? (exige admin.products.editPrice). */
export const linesUpdatePrices = (lines) => (lines ?? []).some((l) => Boolean(l.updateProductPrice));

/**
 * Normaliza las líneas contra los productos y lotes (leídos bajo bloqueo) y calcula los importes.
 * En el borrador el lote puede faltar (se exige al despachar), pero si viene debe ser del producto.
 * Un servicio nunca lleva lote ni seriales.
 * @param {object[]} lines    Líneas del body, ya validadas en forma.
 * @param {Map} productsById  prd_id → { prd_id, prd_code, prd_name, pty_id }
 * @param {Map} lotsById      lot_id → { lot_id, prd_id, lot_number }
 * @returns {{ lines: {data: object, serIds: number[]}[], totals: {sal_subtotal, sal_vat, sal_total} }}
 */
export const resolveLines = (lines, productsById, lotsById) => {
  const list = mergeLines(lines);
  if (list.length > MAX_LINES) throw badRequest(MESSAGES.tooManyLines);

  const resolved = list.map((line, index) => {
    const product = productsById.get(line.prdId);
    const type = productTypeById(product.pty_id);
    const stocked = tracksStock(product);
    let lotId = null;
    if (stocked && line.lotId) {
      const lot = lotsById.get(line.lotId);
      if (!lot || lot.prd_id !== product.prd_id) throw badRequest(`El lote elegido no es de ${product.prd_code}.`);
      lotId = lot.lot_id;
    }
    const serIds = stocked && type?.usesSerial ? line.serIds : [];
    if (line.serIds.length && !type?.usesSerial) throw badRequest(`${product.prd_code} no maneja seriales.`);
    if (serIds.length && !lotId) throw badRequest(`Elige el lote de ${product.prd_code} antes de sus seriales.`);
    if (serIds.length > line.quantity) throw badRequest(`${product.prd_code} tiene más seriales que unidades.`);

    const { subtotal, vat, total } = lineAmounts(line.quantity, line.unitPrice, SALE_VAT_RATE);
    const profitPercent = hasValue(line.profitPercent) ? toPercent(line.profitPercent) : null;
    if (profitPercent !== null && !isProfitPercentInRange(profitPercent)) throw badRequest(PRICE_MESSAGES.percentRange(product.prd_code));
    return {
      serIds,
      data: {
        sll_order: index + 1,
        prd_id: product.prd_id,
        lot_id: lotId,
        sll_quantity: line.quantity,
        sll_unit_price: toMoney(line.unitPrice),
        sll_vat_rate: toPercent(SALE_VAT_RATE),
        sll_subtotal: subtotal,
        sll_vat: vat,
        sll_total: total,
        sll_update_product_price: Boolean(line.updateProductPrice),
        sll_profit_percent: profitPercent,
      },
    };
  });

  // Un producto tiene un solo precio: las líneas marcadas del mismo producto llevan el mismo.
  assertSinglePricePerProduct(
    resolved
      .filter((l) => l.data.sll_update_product_price)
      .map((l) => ({ prdId: l.data.prd_id, code: productsById.get(l.data.prd_id).prd_code, price: l.data.sll_unit_price }))
  );

  return { lines: resolved, totals: totalsOf(resolved.map((l) => l.data)) };
};

/** Totales de la venta: suma de las líneas ya redondeadas (INV-V2). */
export const totalsOf = (lineRows) => ({
  sal_subtotal: sumMoney(lineRows.map((l) => l.sll_subtotal)),
  sal_vat: sumMoney(lineRows.map((l) => l.sll_vat)),
  sal_total: sumMoney(lineRows.map((l) => l.sll_total)),
});

/**
 * Importes de líneas sin guardar (vista previa mientras se digita): la misma regla de redondeo que al
 * guardar (DEC-024: el cliente no calcula importes). Devuelve texto.
 */
export const previewAmounts = (lines) => {
  const rows = (lines ?? []).map((line) => {
    const { subtotal, vat, total } = lineAmounts(line.quantity, line.unitPrice, SALE_VAT_RATE);
    return { sll_subtotal: subtotal, sll_vat: vat, sll_total: total };
  });
  const totals = totalsOf(rows);
  return {
    lines: rows.map((r) => ({ subtotal: moneyText(r.sll_subtotal), vat: moneyText(r.sll_vat), total: moneyText(r.sll_total) })),
    subtotal: moneyText(totals.sal_subtotal),
    vat: moneyText(totals.sal_vat),
    total: moneyText(totals.sal_total),
  };
};

/**
 * Guardas del despacho sobre las líneas guardadas (INV-V3, INV-V5): al menos una; cada producto con
 * inventario con lote de ese producto y no vencido a la fecha de la venta; un servicio sin lote.
 * La existencia se verifica después, bajo el bloqueo de los lotes (stockLedger.removeStock).
 * @param {Map} lotsById  lot_id → { lot_id, prd_id, lot_number, lot_expiry_date }
 */
export const assertReadyToDispatch = (lineRows, productsById, lotsById, saleDate) => {
  if (lineRows.length === 0) throw badRequest(MESSAGES.noLines);
  const date = dateText(saleDate);
  for (const line of lineRows) {
    const product = productsById.get(line.prd_id);
    if (!tracksStock(product)) {
      if (line.lot_id) throw badRequest(`${product.prd_name} es un servicio: no lleva lote.`);
      continue;
    }
    if (!line.lot_id) throw badRequest(`Indica el lote de ${product.prd_code}.`);
    const lot = lotsById.get(line.lot_id);
    if (!lot || lot.prd_id !== product.prd_id) throw badRequest(`El lote elegido no es de ${product.prd_code}.`);
    const expiry = dateText(lot.lot_expiry_date);
    // Un producto con vencimiento siempre maneja lote (INV-D09): el lote vencido tiene número.
    if (expiry && expiry < date) throw badRequest(`El lote ${lot.lot_number} de ${product.prd_code} venció el ${expiry}: no se puede despachar.`);
  }
};

/** Texto de las líneas para la bitácora: "1. 35 × 4 @ 5000.00 lote L1 vence 2027-01-31 costo 3200.00" unidas con " | ". */
export const linesText = (lineRows, productsById, lotsById) =>
  lineRows
    .map((line) => {
      const code = productsById.get(line.prd_id)?.prd_code ?? `#${line.prd_id}`;
      const parts = [`${line.sll_order}. ${code} × ${line.sll_quantity} @ ${moneyText(line.sll_unit_price)}`];
      const lot = line.lot_id ? lotsById.get(line.lot_id) : null;
      if (lot?.lot_number) parts.push(`lote ${lot.lot_number}`);
      if (lot?.lot_expiry_date) parts.push(`vence ${dateText(lot.lot_expiry_date)}`);
      if (line.sll_unit_cost !== null && line.sll_unit_cost !== undefined) parts.push(`costo ${moneyText(line.sll_unit_cost)}`);
      const serials = line.serials ?? [];
      if (serials.length) parts.push(`[${serials.join(", ")}]`);
      if (line.sll_update_product_price) {
        const percent = line.sll_profit_percent === null || line.sll_profit_percent === undefined ? "" : ` (${percentText(line.sll_profit_percent)}%)`;
        parts.push(`actualiza el precio del producto${percent}`);
      }
      return parts.join(" ");
    })
    .join(" | ");
