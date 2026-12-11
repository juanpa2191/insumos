// Copia de las compras confirmadas de una BD a otra (por ejemplo, de desarrollo a producción), en dos pasos:
//
// 1. `node scripts/copyPurchases.js --export` lee las compras CONFIRMADAS no eliminadas de la BD de
//    DATABASE_URL y las escribe en docs/info/carga/compras.json. Proveedor, producto, marca y laboratorio
//    van por su documento, código o nombre: los ids cambian de una BD a otra.
// 2. Con DATABASE_URL apuntando a la otra BD: `node scripts/copyPurchases.js --dry-run` revisa sin escribir y
//    `node scripts/copyPurchases.js` crea y confirma cada compra POR LOS SERVICES (savePurchase,
//    confirmPurchase), en orden de fecha: lote, kardex, último costo por proveedor y bitácora con el
//    administrador como autor. Confirmar HACE ENTRAR LA MERCANCÍA. No cambia precios de venta.
//
// Antes, en la BD de destino: productos (importPortfolio.js) y proveedores (importSuppliers.js).
// Se puede repetir: una factura ya cargada para el proveedor (no anulada) no se vuelve a crear.
// Marca, laboratorio y registro sanitario de la línea solo se envían si difieren de los del producto; si
// no, el service propone los del lote ya recibido o los del producto, como en la pantalla.
import "../src/bootstrap/loadEnv.js";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = fileURLToPath(new URL("../../docs/info/carga/compras.json", import.meta.url));
const EXPORT = process.argv.includes("--export");
const DRY_RUN = process.argv.includes("--dry-run");
const ADMIN_PROFILE_ID = 1;

const { prisma } = await import("../src/common/configs/prismaClient.js");
const { DELETED_STATUS } = await import("../src/common/constants/status.constants.js");
const { savePurchase, confirmPurchase, deletePurchase } = await import("../src/modules/purchasing/purchases/purchases.service.js");
const { STATES } = await import("../src/modules/purchasing/purchases/purchasesTerms.js");

const day = (date) => (date ? date.toISOString().slice(0, 10) : null);

const exportPurchases = async () => {
  const purchases = await prisma.tbl_purchases.findMany({
    where: { pur_state: STATES.CONFIRMED, sta_id: { not: DELETED_STATUS } },
    orderBy: [{ pur_invoice_date: "asc" }, { pur_id: "asc" }],
    select: {
      pur_id: true,
      pur_invoice_number: true,
      pur_invoice_date: true,
      pur_notes: true,
      tbl_suppliers: { select: { sup_document_number: true, sup_business_name: true } },
      tbl_purchase_lines: {
        orderBy: { pul_order: "asc" },
        select: {
          pul_quantity: true,
          pul_unit_cost: true,
          pul_vat_rate: true,
          pul_lot_number: true,
          pul_expiry_date: true,
          pul_sanitary_registration: true,
          tbl_brands: { select: { bra_name: true } },
          tbl_laboratories: { select: { lab_name: true } },
          tbl_products: {
            select: {
              prd_code: true,
              prd_sanitary_registration: true,
              tbl_brands: { select: { bra_name: true } },
              tbl_laboratories: { select: { lab_name: true } },
            },
          },
          tbl_purchase_line_serials: { select: { pls_serial: true } },
        },
      },
    },
  });
  const differs = (lineValue, productValue) => (lineValue && lineValue !== productValue ? lineValue : null);
  const rows = purchases.map((p) => ({
    supplierDocument: p.tbl_suppliers.sup_document_number,
    supplierName: p.tbl_suppliers.sup_business_name,
    invoiceNumber: p.pur_invoice_number,
    invoiceDate: day(p.pur_invoice_date),
    notes: p.pur_notes,
    lines: p.tbl_purchase_lines.map((l) => ({
      productCode: l.tbl_products.prd_code,
      quantity: l.pul_quantity,
      unitCost: l.pul_unit_cost.toFixed(2),
      vatRate: l.pul_vat_rate.toFixed(2),
      lotNumber: l.pul_lot_number,
      expiryDate: day(l.pul_expiry_date),
      brandName: differs(l.tbl_brands?.bra_name, l.tbl_products.tbl_brands?.bra_name),
      laboratoryName: differs(l.tbl_laboratories?.lab_name, l.tbl_products.tbl_laboratories?.lab_name),
      sanitaryRegistration: differs(l.pul_sanitary_registration, l.tbl_products.prd_sanitary_registration),
      serials: l.tbl_purchase_line_serials.map((s) => s.pls_serial),
    })),
  }));
  writeFileSync(FILE, `${JSON.stringify(rows, null, 2)}\n`, "utf8");
  const lines = rows.reduce((sum, r) => sum + r.lines.length, 0);
  console.log(`Exportadas ${rows.length} compras confirmadas (${lines} líneas) a docs/info/carga/compras.json.`);
  const manual = rows.filter((r) => !r.notes?.includes("CARGA DE PRUEBA"));
  for (const r of manual) console.log(`  No viene de la carga de prueba: ${r.invoiceDate} ${r.supplierName} factura ${r.invoiceNumber}`);
};

const byName = async (model, idField, nameField) =>
  new Map((await prisma[model].findMany({ where: { sta_id: { not: DELETED_STATUS } }, select: { [idField]: true, [nameField]: true } })).map((r) => [r[nameField], r[idField]]));

/** Proveedor de la compra, o el motivo por el que no entra, o si ya está cargada. */
const checkPurchase = async (p, suppliers, products) => {
  const supId = suppliers.get(p.supplierDocument);
  if (!supId) return { error: `el proveedor ${p.supplierDocument} no existe (corre antes importSuppliers.js)` };
  const missing = p.lines.find((l) => !products.has(l.productCode));
  if (missing) return { error: `el producto ${missing.productCode} no existe (corre antes importPortfolio.js)` };
  const existing = await prisma.tbl_purchases.findFirst({
    where: { sup_id: supId, pur_invoice_number: p.invoiceNumber, sta_id: { not: DELETED_STATUS }, pur_state: { not: STATES.CANCELLED } },
    select: { pur_id: true },
  });
  return existing ? { existed: true } : { supId };
};

/** Línea para savePurchase; marca y laboratorio solo si la línea los trae distintos del producto. */
const toLineInput = (l, { products, brands, laboratories }) => ({
  prdId: products.get(l.productCode),
  quantity: l.quantity,
  unitCost: l.unitCost,
  vatRate: l.vatRate,
  lotNumber: l.lotNumber,
  expiryDate: l.expiryDate,
  ...(brands.has(l.brandName) ? { braId: brands.get(l.brandName) } : {}),
  ...(laboratories.has(l.laboratoryName) ? { labId: laboratories.get(l.laboratoryName) } : {}),
  ...(l.sanitaryRegistration ? { sanitaryRegistration: l.sanitaryRegistration } : {}),
  serials: l.serials,
});

const importPurchases = async () => {
  const admin = await prisma.tbl_users.findFirst({
    where: { pro_id: ADMIN_PROFILE_ID, sta_id: { not: DELETED_STATUS } },
    orderBy: { use_id: "asc" },
    select: { use_id: true, use_email: true },
  });
  if (!admin) throw new Error("No hay un usuario con el perfil Administrador para firmar la carga.");
  const newCtx = () => ({ useId: admin.use_id, ip: "copyPurchases", operationId: randomUUID() });

  const suppliers = await byName("tbl_suppliers", "sup_id", "sup_document_number");
  const products = await byName("tbl_products", "prd_id", "prd_code");
  const brands = await byName("tbl_brands", "bra_id", "bra_name");
  const laboratories = await byName("tbl_laboratories", "lab_id", "lab_name");

  const refs = { products, brands, laboratories };
  const totals = { created: 0, existed: 0, failed: 0 };
  for (const p of JSON.parse(readFileSync(FILE, "utf8"))) {
    const label = `${p.invoiceDate} ${p.supplierName} factura ${p.invoiceNumber}`;
    const fail = (message) => {
      totals.failed += 1;
      console.log(`  ERROR ${label}: ${message}`);
    };
    const check = await checkPurchase(p, suppliers, products);
    if (check.error) {
      fail(check.error);
      continue;
    }
    if (check.existed) {
      totals.existed += 1;
      continue;
    }
    const { supId } = check;
    if (DRY_RUN) {
      totals.created += 1;
      continue;
    }
    const input = {
      supId,
      invoiceNumber: p.invoiceNumber,
      invoiceDate: p.invoiceDate,
      notes: p.notes,
      lines: p.lines.map((l) => toLineInput(l, refs)),
    };
    let purId = null;
    try {
      ({ purId } = await savePurchase({ purId: 0, input, canEditPrice: false, ctx: newCtx(), idempotencyKey: null }));
      await confirmPurchase({ purId, ctx: newCtx(), idempotencyKey: randomUUID() });
      totals.created += 1;
    } catch (err) {
      if (purId) await deletePurchase({ purId, ctx: newCtx() }).catch(() => {});
      fail(err.message);
    }
  }
  console.log(`${DRY_RUN ? "PRUEBA (no se escribió nada). " : ""}Autor: ${admin.use_email}.`);
  console.log(`Compras: ${totals.created} ${DRY_RUN ? "por cargar" : "cargadas y confirmadas"}, ${totals.existed} ya existían, ${totals.failed} con error.`);
};

try {
  await (EXPORT ? exportPurchases() : importPurchases());
} finally {
  await prisma.$disconnect();
}
