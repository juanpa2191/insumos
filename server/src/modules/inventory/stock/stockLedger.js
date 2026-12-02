// Escrituras del inventario que hacen otros módulos dentro de SU transacción (CROSS_MODULE_OPERATION,
// regla 2): reciben el tx, nunca abren otra. La existencia no se guarda: es la suma de los
// movimientos del lote (regla 3, INV-I1). Hoy las usa la compra; las ventas usarán las mismas.
import { httpError } from "../../../common/utils/httpError.utils.js";

export const MOVEMENT_TYPES = Object.freeze({ PURCHASE: "PURCHASE", PURCHASE_CANCEL: "PURCHASE_CANCEL" });
export const MOVEMENT_NAMES = Object.freeze({ PURCHASE: "Compra", PURCHASE_CANCEL: "Anulación de compra" });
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
