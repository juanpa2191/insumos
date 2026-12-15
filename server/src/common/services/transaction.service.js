// Utilidad única de transacción (ADR-0004, DEC-012, DEC-015). Prohibido prisma.$transaction
// fuera de este archivo: test/common/services/transaction.service.test.js lo hace cumplir.
//
// - REPEATABLE READ declarado en cada transacción.
// - Espera de bloqueo de 3 s (SET innodb_lock_wait_timeout): agotada → 503 (error.middleware).
// - withLockedTransaction bloquea con SELECT … FOR UPDATE como PRIMERA sentencia, en el orden de
//   LOCK_ORDER y por id ascendente, antes de entregar el tx.
// - Reintento del interbloqueo (hasta 2 veces) solo con { idempotent: true }.
import { prisma } from "../configs/prismaClient.js";
import { logger } from "../configs/logger.config.js";
import { isDeadlock } from "../utils/dbErrors.utils.js";

/**
 * Orden fijo de bloqueo entre entidades: raíces del dominio (de la más externa a la más interna)
 * → documentos → perfil → usuario → catálogos → configuración. Una entidad nueva se agrega en su
 * posición y se registra en LOCKABLE (y se actualiza ADR-0004).
 */
export const LOCK_ORDER = Object.freeze([
  // — la factura recibida por correo antes que la compra en que se convierte (SPEC_FACTURAS_CORREO) —
  "FACTURA_RECIBIDA",
  // — documentos: la compra y la venta antes que todo lo que tocan (tercero, productos, lotes);
  //   ningún flujo bloquea las dos —
  "COMPRA",
  "VENTA",
  // — pago a proveedor: registrar bloquea sus compras; anular y los soportes, el pago. Ningún flujo
  //   bloquea los dos (SPEC_PAGOS_PROVEEDORES) —
  "PAGO_PROVEEDOR",
  // — documentos de cobro: después de la venta de la que salen (SPEC_COBRO) —
  "DOCUMENTO_COBRO",
  // — raíces del dominio del proyecto —
  "PERFIL",
  "USUARIO",
  // — maestros: cliente y proveedor antes que el producto (una venta o una compra bloqueará el
  //   tercero y luego sus productos) —
  "CLIENTE",
  "PROVEEDOR",
  // — catálogos (DEC-019): el producto primero, porque al guardarlo bloquea los catálogos que referencia —
  "PRODUCTO",
  // — lotes de inventario: después del producto (una compra o una venta bloquea el producto y luego sus lotes) —
  "LOTE",
  "CATEGORIA",
  "MARCA",
  "LABORATORIO",
  "PRESENTACION",
  "FORMA_FARMACEUTICA",
  "VIA_ADMINISTRACION",
  // — configuración —
  "PARAMETRO",
]);

/** Tabla y columna id de cada entidad bloqueable. Nombres fijos: nunca vienen de la petición. */
export const LOCKABLE = Object.freeze({
  FACTURA_RECIBIDA: { table: "tbl_received_invoices", idColumn: "rin_id" },
  COMPRA: { table: "tbl_purchases", idColumn: "pur_id" },
  VENTA: { table: "tbl_sales", idColumn: "sal_id" },
  PAGO_PROVEEDOR: { table: "tbl_supplier_payments", idColumn: "spm_id" },
  DOCUMENTO_COBRO: { table: "tbl_billing_documents", idColumn: "bdo_id" },
  PERFIL: { table: "tbl_profiles", idColumn: "pro_id" },
  USUARIO: { table: "tbl_users", idColumn: "use_id" },
  CLIENTE: { table: "tbl_customers", idColumn: "cus_id" },
  PROVEEDOR: { table: "tbl_suppliers", idColumn: "sup_id" },
  PRODUCTO: { table: "tbl_products", idColumn: "prd_id" },
  LOTE: { table: "tbl_inventory_lots", idColumn: "lot_id" },
  CATEGORIA: { table: "tbl_categories", idColumn: "cat_id" },
  MARCA: { table: "tbl_brands", idColumn: "bra_id" },
  LABORATORIO: { table: "tbl_laboratories", idColumn: "lab_id" },
  PRESENTACION: { table: "tbl_presentations", idColumn: "prs_id" },
  FORMA_FARMACEUTICA: { table: "tbl_pharmaceutical_forms", idColumn: "phf_id" },
  VIA_ADMINISTRACION: { table: "tbl_administration_routes", idColumn: "adr_id" },
  PARAMETRO: { table: "tbl_settings", idColumn: "set_id" },
});

export const LOCK_WAIT_TIMEOUT_SECONDS = 3;
const TRANSACTION_OPTIONS = Object.freeze({ isolationLevel: "RepeatableRead", maxWait: 5_000, timeout: 15_000 });
const MAX_DEADLOCK_RETRIES = 2;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const prepare = (tx) => tx.$executeRawUnsafe(`SET SESSION innodb_lock_wait_timeout = ${LOCK_WAIT_TIMEOUT_SECONDS}`);

const normalizeLocks = (locks) => {
  const entities = Object.keys(locks ?? {});
  if (entities.length === 0) {
    throw new Error("withLockedTransaction necesita al menos una entidad a bloquear.");
  }
  for (const entity of entities) {
    if (!LOCK_ORDER.includes(entity) || !LOCKABLE[entity]) {
      throw new Error(`Entidad de bloqueo no registrada: ${entity}. Agrégala a LOCK_ORDER y LOCKABLE.`);
    }
  }
  return entities
    .sort((a, b) => LOCK_ORDER.indexOf(a) - LOCK_ORDER.indexOf(b))
    .map((entity) => {
      const raw = Array.isArray(locks[entity]) ? locks[entity] : [locks[entity]];
      const ids = [...new Set(raw.map(Number))];
      if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
        throw new Error(`Id inválido para bloquear ${entity}.`);
      }
      return { entity, ids: ids.sort((a, b) => a - b) };
    });
};

const lockRows = async (tx, plan) => {
  const locked = {};
  for (const { entity, ids } of plan) {
    const { table, idColumn } = LOCKABLE[entity];
    const placeholders = ids.map(() => "?").join(", ");
    const rows = await tx.$queryRawUnsafe(
      `SELECT ${idColumn} AS id FROM ${table} WHERE ${idColumn} IN (${placeholders}) ORDER BY ${idColumn} FOR UPDATE`,
      ...ids
    );
    locked[entity] = rows.map((row) => Number(row.id));
  }
  return locked;
};

const runWithRetry = async (work, { idempotent = false } = {}) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(work, TRANSACTION_OPTIONS);
    } catch (err) {
      if (!idempotent || !isDeadlock(err) || attempt >= MAX_DEADLOCK_RETRIES) throw err;
      logger.warn(`Interbloqueo en una operación idempotente; reintento ${attempt + 1} de ${MAX_DEADLOCK_RETRIES}.`);
      await sleep(30 + Math.floor(Math.random() * 120));
    }
  }
};

/** Transacción sin bloqueo previo: crear, o una sola sentencia condicionada atómica. */
export const withTransaction = (fn, options = {}) =>
  runWithRetry(async (tx) => {
    await prepare(tx);
    return fn(tx);
  }, options);

/**
 * Transacción sobre registros existentes. `locks`: { ENTIDAD: id | [ids] }. La utilidad ordena y
 * bloquea antes de entregar el tx; `locked` trae los ids que existían ({ PERFIL: [3] }).
 */
export const withLockedTransaction = (locks, fn, options = {}) => {
  const plan = normalizeLocks(locks);
  return runWithRetry(async (tx) => {
    await prepare(tx);
    const locked = await lockRows(tx, plan);
    return fn(tx, locked);
  }, options);
};
