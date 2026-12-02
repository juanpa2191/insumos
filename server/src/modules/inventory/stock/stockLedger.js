// Escrituras del inventario que hacen otros módulos dentro de SU transacción (CROSS_MODULE_OPERATION,
// regla 2): reciben el tx, nunca abren otra. La existencia no se guarda: es la suma de los
// movimientos del lote (regla 3, INV-I1). Las usan la compra (entradas) y la venta (salidas).
import { httpError } from "../../../common/utils/httpError.utils.js";
import { weightedUnitCost } from "../../../common/utils/money.utils.js";

export const MOVEMENT_TYPES = Object.freeze({ PURCHASE: "PURCHASE", PURCHASE_CANCEL: "PURCHASE_CANCEL", SALE: "SALE", SALE_CANCEL: "SALE_CANCEL" });
export const MOVEMENT_NAMES = Object.freeze({ PURCHASE: "Compra", PURCHASE_CANCEL: "Anulación de compra", SALE: "Venta", SALE_CANCEL: "Anulación de venta" });
export const SERIAL_STATES = Object.freeze({ IN_STOCK: "IN_STOCK", SOLD: "SOLD", CANCELLED: "CANCELLED" });

const dateOnly = (value) => (value ? value.toISOString().slice(0, 10) : null);

/** Existencia por lote: Map lot_id → cantidad (entero). Los lotes sin movimientos valen 0. */
export const stockByLot = async (client, lotIds) => {
  const ids = [...new Set(lotIds)];
  if (!ids.length) return new Map();
  const groups = await client.tbl_inventory_movements.groupBy({ by: ["lot_id"], where: { lot_id: { in: ids } }, _sum: { mov_quantity: true } });
  const stock = new Map(ids.map((id) => [id, 0]));
  for (const group of groups) stock.set(group.lot_id, group._sum.mov_quantity ?? 0);
  return stock;
};

/**
 * Lote de un producto por número (nulo si el producto no maneja lote), creándolo si no existe (INV-I2).
 * Un lote existente con otro vencimiento se rechaza: el mismo lote no puede vencer en dos fechas.
 * Debe llamarse con el PRODUCTO bloqueado: así dos compras no crean el mismo lote a la vez.
 */
export const obtainLot = async (tx, { product, lotNumber, expiryDate, purId, ctx }) => {
  const existing = await tx.tbl_inventory_lots.findFirst({ where: { prd_id: product.prd_id, lot_number_key: lotNumber ?? "" } });
  if (existing) {
    if (lotNumber && dateOnly(existing.lot_expiry_date) !== dateOnly(expiryDate)) {
      const current = dateOnly(existing.lot_expiry_date) ?? "sin fecha";
      throw httpError(409, `El lote ${lotNumber} de ${product.prd_code} ya existe con vencimiento ${current}.`);
    }
    return existing;
  }
  return tx.tbl_inventory_lots.create({
    data: { prd_id: product.prd_id, lot_number: lotNumber ?? null, lot_expiry_date: expiryDate ?? null, pur_id: purId ?? null, lot_create_by: ctx.useId },
  });
};

/** Entrada al lote (cantidad positiva) con su costo y el documento que la originó. */
export const addMovement = (tx, { lotId, type, quantity, unitCost = null, purId = null, pulId = null, ctx }) =>
  tx.tbl_inventory_movements.create({
    data: { lot_id: lotId, mov_type: type, mov_quantity: quantity, mov_unit_cost: unitCost, pur_id: purId, pul_id: pulId, mov_create_by: ctx.useId },
  });

/** Seriales nuevos en existencia; un serial vigente repetido del mismo producto es 409 (INV-I6). */
export const addSerials = async (tx, { product, lotId, pulId, serials, ctx }) => {
  if (!serials.length) return;
  const taken = await tx.tbl_inventory_serials.findFirst({
    where: { prd_id: product.prd_id, ser_serial: { in: serials }, ser_state: { not: SERIAL_STATES.CANCELLED } },
    select: { ser_serial: true },
  });
  if (taken) throw httpError(409, `El serial ${taken.ser_serial} de ${product.prd_code} ya está en el inventario.`);
  await tx.tbl_inventory_serials.createMany({
    data: serials.map((serial) => ({
      prd_id: product.prd_id,
      lot_id: lotId,
      ser_serial: serial,
      ser_state: SERIAL_STATES.IN_STOCK,
      pul_id: pulId,
      ser_create_by: ctx.useId,
      ser_update_by: ctx.useId,
    })),
  });
};

/**
 * Revierte las entradas de un documento: verifica bajo bloqueo que cada lote tenga existencia para
 * retirar lo que entró (INV-I1), anula sus seriales y escribe los movimientos negativos.
 * @param {object[]} entries  [{ lot_id, mov_quantity, mov_unit_cost, pul_id, label }] movimientos positivos a revertir;
 *                            `label` describe el lote en el mensaje ("del lote L1 de 35").
 */
export const reverseEntries = async (tx, { entries, type, purId, pulIds, ctx }) => {
  const stock = await stockByLot(tx, entries.map((e) => e.lot_id));
  const needed = new Map();
  for (const entry of entries) needed.set(entry.lot_id, (needed.get(entry.lot_id) ?? 0) + entry.mov_quantity);
  for (const entry of entries) {
    if ((stock.get(entry.lot_id) ?? 0) < needed.get(entry.lot_id)) {
      throw httpError(409, `No se puede anular: ${entry.label} ya salieron unidades.`);
    }
  }

  if (pulIds.length) {
    const sold = await tx.tbl_inventory_serials.findFirst({ where: { pul_id: { in: pulIds }, ser_state: SERIAL_STATES.SOLD }, select: { ser_serial: true } });
    if (sold) throw httpError(409, `No se puede anular: el serial ${sold.ser_serial} ya salió del inventario.`);
    await tx.tbl_inventory_serials.updateMany({
      where: { pul_id: { in: pulIds }, ser_state: SERIAL_STATES.IN_STOCK },
      data: { ser_state: SERIAL_STATES.CANCELLED, ser_update_by: ctx.useId },
    });
  }

  await tx.tbl_inventory_movements.createMany({
    data: entries.map((entry) => ({
      lot_id: entry.lot_id,
      mov_type: type,
      mov_quantity: -entry.mov_quantity,
      mov_unit_cost: entry.mov_unit_cost,
      pur_id: purId,
      pul_id: entry.pul_id,
      mov_create_by: ctx.useId,
    })),
  });
};

/**
 * Costo unitario de cada lote: promedio ponderado de sus entradas de compra vigentes (las anulaciones
 * restan). Map lot_id → Decimal, o null si el lote no tiene entradas con costo (p. ej. cargado del
 * portafolio sin existencia). Es el costo que lleva la salida de una venta (SPEC_VENTAS, "Riesgos").
 */
export const lotUnitCosts = async (client, lotIds) => {
  const ids = [...new Set(lotIds)];
  const costs = new Map(ids.map((id) => [id, null]));
  if (!ids.length) return costs;
  const entries = await client.tbl_inventory_movements.findMany({
    where: { lot_id: { in: ids }, mov_type: { in: [MOVEMENT_TYPES.PURCHASE, MOVEMENT_TYPES.PURCHASE_CANCEL] } },
    select: { lot_id: true, mov_quantity: true, mov_unit_cost: true },
  });
  const byLot = new Map();
  for (const e of entries) byLot.set(e.lot_id, [...(byLot.get(e.lot_id) ?? []), { quantity: e.mov_quantity, unitCost: e.mov_unit_cost }]);
  for (const [lotId, list] of byLot) costs.set(lotId, weightedUnitCost(list));
  return costs;
};

const capitalize = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;

/** 409 si algún lote no tiene existencia para todo lo que el documento saca de él (INV-I1). */
const assertStockFor = async (tx, lines) => {
  const stock = await stockByLot(tx, lines.map((l) => l.lotId));
  const needed = new Map();
  for (const line of lines) needed.set(line.lotId, (needed.get(line.lotId) ?? 0) + line.quantity);
  for (const line of lines) {
    const available = stock.get(line.lotId) ?? 0;
    if (available < needed.get(line.lotId)) {
      throw httpError(409, `${capitalize(line.label)} hay ${available}; la venta saca ${needed.get(line.lotId)}.`, { lotId: line.lotId, available });
    }
  }
};

/** Marca vendidos los seriales elegidos: deben ser del lote de su línea y estar en existencia. */
const sellSerials = async (tx, lines, ctx) => {
  const serIds = lines.flatMap((l) => l.serIds ?? []);
  if (!serIds.length) return;
  const serials = await tx.tbl_inventory_serials.findMany({ where: { ser_id: { in: serIds } }, select: { ser_id: true, ser_serial: true, ser_state: true, lot_id: true } });
  const byId = new Map(serials.map((s) => [s.ser_id, s]));
  for (const line of lines) {
    for (const serId of line.serIds ?? []) {
      const serial = byId.get(serId);
      if (serial?.lot_id !== line.lotId) throw httpError(400, `El serial elegido no es ${line.label}.`);
      if (serial.ser_state !== SERIAL_STATES.IN_STOCK) throw httpError(409, `El serial ${serial.ser_serial} ya se vendió.`);
    }
  }
  await tx.tbl_inventory_serials.updateMany({ where: { ser_id: { in: serIds } }, data: { ser_state: SERIAL_STATES.SOLD, ser_update_by: ctx.useId } });
};

/**
 * Salida de un documento de venta: verifica bajo bloqueo de los LOTES que cada uno tenga existencia
 * para todo lo que el documento saca de él (INV-I1), marca vendidos sus seriales y escribe los
 * movimientos negativos. Debe llamarse con los lotes bloqueados (PRODUCTO → LOTE).
 * @param {object[]} lines [{ sllId, lotId, quantity, unitCost, serIds, label }]; `label` describe el lote
 *                         en el mensaje ("del lote L1 de 35").
 */
export const removeStock = async (tx, { salId, lines, ctx }) => {
  await assertStockFor(tx, lines);
  await sellSerials(tx, lines, ctx);
  await tx.tbl_inventory_movements.createMany({
    data: lines.map((line) => ({
      lot_id: line.lotId,
      mov_type: MOVEMENT_TYPES.SALE,
      mov_quantity: -line.quantity,
      mov_unit_cost: line.unitCost ?? null,
      sal_id: salId,
      sll_id: line.sllId,
      mov_create_by: ctx.useId,
    })),
  });
};

/**
 * Devuelve al inventario lo que sacó una venta (anulación): un movimiento positivo por cada salida,
 * al mismo lote y con el mismo costo, y sus seriales otra vez en existencia. Devolver solo suma: no
 * necesita verificar existencia.
 * @param {object[]} exits  Movimientos SALE de la venta: [{ lot_id, mov_quantity (negativa), mov_unit_cost, sll_id }].
 */
export const returnStock = async (tx, { salId, exits, serIds, ctx }) => {
  if (serIds.length) {
    await tx.tbl_inventory_serials.updateMany({
      where: { ser_id: { in: serIds }, ser_state: SERIAL_STATES.SOLD },
      data: { ser_state: SERIAL_STATES.IN_STOCK, ser_update_by: ctx.useId },
    });
  }
  if (!exits.length) return;
  await tx.tbl_inventory_movements.createMany({
    data: exits.map((exit) => ({
      lot_id: exit.lot_id,
      mov_type: MOVEMENT_TYPES.SALE_CANCEL,
      mov_quantity: -exit.mov_quantity,
      mov_unit_cost: exit.mov_unit_cost,
      sal_id: salId,
      sll_id: exit.sll_id,
      mov_create_by: ctx.useId,
    })),
  });
};
