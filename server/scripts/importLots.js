// Carga de los lotes del portafolio (docs/specs/SPEC_COMPRAS.md, decisión 10). Lee
// docs/info/carga/lotes.csv (lo genera docs/info/carga/extraer_portafolio.py) y registra el lote y el
// vencimiento de cada producto SIN EXISTENCIA: los Word no traen cantidades, y la existencia solo sale
// de los movimientos (INV-I1). Así la compra propone esos lotes desde el primer día.
//
// Usa obtainLot, la misma función de la compra, con el PRODUCTO bloqueado: no duplica un lote y rechaza
// el mismo lote con otro vencimiento. El lote toma la marca, el laboratorio y el registro del producto
// (migración 0041); uno cargado antes sin ellos se completa al repetir el script. Solo productos que
// manejan lote; el vencimiento solo si el producto lo maneja.
//
// `node scripts/importLots.js` desde server/. Se puede repetir: un lote que ya existe igual no se vuelve
// a crear. El resultado queda en docs/info/carga/resultado_lotes.csv.
import "../src/bootstrap/loadEnv.js";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cleanLot, parseExpiry } from "./portfolioLots.js";

const CARGA = fileURLToPath(new URL("../../docs/info/carga/", import.meta.url));

const { prisma } = await import("../src/common/configs/prismaClient.js");
const { DELETED_STATUS } = await import("../src/common/constants/status.constants.js");
const { withLockedTransaction } = await import("../src/common/services/transaction.service.js");
const { obtainLot } = await import("../src/modules/inventory/stock/stockLedger.js");
const { registrationKey } = await import("../src/modules/inventory/stock/lotIdentity.js");

const ADMIN_PROFILE_ID = 1;

// Errores de digitación del Word confirmados por el usuario: código y lote → vencimiento correcto.
const CORRECTIONS = new Map([
  ["4-B|0018", "2026-05-27"], // el Word dice 27.05.2076 (confirmado el 2026-12-02)
]);

const BOM = String.fromCodePoint(0xfeff);
const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

const readRows = () =>
  readFileSync(`${CARGA}lotes.csv`, "utf8")
    .replace(BOM, "")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const [code, lot, expiry, source] = line.split(";");
      return { code: code?.trim(), lot: lot?.trim() ?? "", expiry: expiry?.trim() ?? "", source: source?.trim() ?? "" };
    });

/** Qué se carga de una fila, o por qué no. */
const plan = (row, product) => {
  if (!product) return { result: "OMITIDO", detail: "No hay un producto con ese código." };
  if (!product.prd_tracks_lot) return { result: "OMITIDO", detail: "El producto no maneja lote." };
  const lotNumber = cleanLot(row.lot);
  if (!lotNumber) return { result: "REVISAR", detail: `Lote ilegible: "${row.lot}".` };
  if (!product.prd_tracks_expiry) return { lotNumber, expiryDate: null };
  const expiryDate = CORRECTIONS.get(`${row.code}|${lotNumber}`) ?? parseExpiry(row.expiry);
  if (!expiryDate) return { result: "REVISAR", detail: `Vencimiento ilegible: "${row.expiry}".` };
  return { lotNumber, expiryDate };
};

/**
 * Lote de esta carga creado antes con marca, laboratorio y registro vacíos (versiones anteriores del script,
 * de antes de la migración 0041): toma los del producto, como hizo la migración con los lotes que ya había.
 * Solo si el lote no viene de una compra ni tiene movimientos. Devuelve si lo completó.
 */
const completeIdentity = async (tx, product, lotNumber) => {
  const hasIdentity = product.bra_id || product.lab_id || product.prd_sanitary_registration;
  if (!hasIdentity) return false;
  const lot = await tx.tbl_inventory_lots.findFirst({
    where: { prd_id: product.prd_id, lot_number_key: lotNumber, pur_id: null, bra_id: null, lab_id: null, lot_sanitary_registration: null },
    select: { lot_id: true },
  });
  if (!lot || (await tx.tbl_inventory_movements.count({ where: { lot_id: lot.lot_id } }))) return false;
  await tx.tbl_inventory_lots.update({
    where: { lot_id: lot.lot_id },
    data: { bra_id: product.bra_id, lab_id: product.lab_id, lot_sanitary_registration: registrationKey(product.prd_sanitary_registration) },
  });
  return true;
};

const run = async () => {
  const admin = await prisma.tbl_users.findFirst({
    where: { pro_id: ADMIN_PROFILE_ID, sta_id: { not: DELETED_STATUS } },
    orderBy: { use_id: "asc" },
    select: { use_id: true },
  });
  if (!admin) throw new Error("No hay un usuario con el perfil Administrador para firmar la carga.");
  const ctx = { useId: admin.use_id };

  const products = new Map(
    (
      await prisma.tbl_products.findMany({
        where: { sta_id: { not: DELETED_STATUS } },
        select: {
          prd_id: true,
          prd_code: true,
          prd_tracks_lot: true,
          prd_tracks_expiry: true,
          bra_id: true,
          lab_id: true,
          prd_sanitary_registration: true,
        },
      })
    ).map((p) => [p.prd_code, p])
  );

  const report = [];
  const totals = {};
  for (const row of readRows()) {
    const product = products.get(row.code);
    const step = plan(row, product);
    let outcome = step;
    if (!step.result) {
      try {
        const before = await prisma.tbl_inventory_lots.count({ where: { prd_id: product.prd_id, lot_number_key: step.lotNumber } });
        const completed = await withLockedTransaction({ PRODUCTO: product.prd_id }, async (tx) => {
          const filled = await completeIdentity(tx, product, step.lotNumber);
          await obtainLot(tx, {
            product,
            lotNumber: step.lotNumber,
            expiryDate: step.expiryDate ? new Date(`${step.expiryDate}T00:00:00Z`) : null,
            brandId: product.bra_id,
            laboratoryId: product.lab_id,
            sanitaryRegistration: product.prd_sanitary_registration,
            purId: null,
            ctx,
          });
          return filled;
        });
        let result = "CARGADO";
        if (before) result = completed ? "COMPLETADO" : "YA EXISTÍA";
        outcome = { result, detail: "" };
      } catch (err) {
        outcome = { result: "REVISAR", detail: err.message };
      }
    }
    totals[outcome.result] = (totals[outcome.result] ?? 0) + 1;
    report.push([row.code, row.lot, row.expiry, step.lotNumber ?? "", step.expiryDate ?? "", outcome.result, outcome.detail, row.source]);
  }

  const header = ["codigo", "lote_word", "vencimiento_word", "lote", "vencimiento", "resultado", "detalle", "origen"];
  const lines = [header, ...report].map((cells) => cells.map(csvCell).join(";"));
  writeFileSync(`${CARGA}resultado_lotes.csv`, `${BOM}${lines.join("\r\n")}\r\n`, "utf8");
  console.log("Lotes del portafolio:", totals);
  console.log("Detalle en docs/info/carga/resultado_lotes.csv");
};

try {
  await run();
} finally {
  await prisma.$disconnect();
}
