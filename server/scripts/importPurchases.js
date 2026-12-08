// Carga DE PRUEBA de las compras de 2026 (docs/info/carga/compras_2026_lineas.csv, que genera
// docs/info/carga/revisar_compras_2026.py). Crea los proveedores que falten y cada factura como una compra
// confirmada, POR LOS SERVICES de la aplicación (saveSupplier, savePurchase, confirmPurchase): mismas reglas
// que la pantalla, lote y kardex, último costo por proveedor y bitácora con el administrador como autor.
//
// `node scripts/importPurchases.js --dry-run` arma y revisa sin escribir. `node scripts/importPurchases.js`
// guarda. Se puede repetir: un proveedor con el mismo NIT, o una factura ya cargada para el proveedor, no se
// vuelve a crear. El resultado, línea por línea, queda en docs/info/carga/resultado_compras.csv.
//
// Qué entra (lo demás queda en el resultado con su motivo):
// - Solo líneas cuyo producto se reconoció con seguridad en el catálogo (coincidencia ≥ 0,75).
// - El lote y el vencimiento, si el producto los maneja; sin ellos la línea no entra (no se inventan).
// - Un lote que ya existe con otro vencimiento no entra.
// - Cantidad 2 cuando el libro no la trae, y el costo sin IVA (ver revisar_compras_2026.py): anotado en
//   las observaciones de la compra.
// - NO cambia el precio de venta de ningún producto.
// - Proveedor nuevo: NIT con el DV calculado, "SIN DIRECCIÓN" en Medellín.
import "../src/bootstrap/loadEnv.js";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CARGA = fileURLToPath(new URL("../../docs/info/carga/", import.meta.url));
const DRY_RUN = process.argv.includes("--dry-run");

const { prisma } = await import("../src/common/configs/prismaClient.js");
const { DELETED_STATUS } = await import("../src/common/constants/status.constants.js");
const { saveSupplier } = await import("../src/modules/partners/suppliers/suppliers.service.js");
const { savePurchase, confirmPurchase, deletePurchase } = await import("../src/modules/purchasing/purchases/purchases.service.js");
const { STATES } = await import("../src/modules/purchasing/purchases/purchasesTerms.js");
const { productTypeById } = await import("../src/common/constants/productTypes.constants.js");

const ADMIN_PROFILE_ID = 1;
const NIT = 1;
const MEDELLIN = 5001;
const MATCH_OK = 0.75;
const LOAD_DATE = new Date().toISOString().slice(0, 10);
const BOM = String.fromCodePoint(0xfeff);
const INVOICE_PATTERN = /^[A-Z0-9][A-Z0-9\-/.]*$/;
const LOT_PATTERN = /^[A-Z0-9][A-Z0-9\-/. ]*$/;

const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

/** CSV con ; y comillas (el que escribe revisar_compras_2026.py). */
const readCsv = (name) => {
  const text = readFileSync(`${CARGA}${name}`, "utf8").replace(BOM, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ";") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const [header, ...data] = rows.filter((r) => r.some(Boolean));
  return data.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
};

const money = (text) => text.replaceAll(".", "").replace(",", ".");
const rate = (text) => text.replace("%", "").replace(",", ".") || "0";
const cleanInvoice = (text) => text.toUpperCase().replace(/\s+/g, "");
const cleanLot = (text) => text.toUpperCase().replace(/\s+/g, " ").trim();
const supplierName = (names) => names.split(" | ")[0].replace(/\s*\(\d+\)$/, "").trim();
const isCompany = (nit) => /^[89]\d{8}$/.test(nit);

/** Producto, lote y vencimiento de la línea, o el motivo por el que no entra. */
const planLine = (line, products, lotExpiry) => {
  const product = products.get(line.catalogo_codigo);
  if (!product || Number(line.coincidencia || 0) < MATCH_OK) return { skip: "producto sin coincidencia segura en el catálogo" };
  if (!productTypeById(product.pty_id)?.tracksStock) return { skip: "el producto es un servicio" };
  const quantity = Number(line.cantidad);
  if (!Number.isInteger(quantity) || quantity < 1) return { skip: `cantidad inválida: ${line.cantidad}` };
  const lotNumber = product.prd_tracks_lot ? cleanLot(line.lote) : null;
  if (product.prd_tracks_lot && !lotNumber) return { skip: "el producto maneja lote y la línea no lo trae" };
  if (lotNumber && (lotNumber.length > 40 || !LOT_PATTERN.test(lotNumber))) return { skip: `lote con caracteres no válidos: ${lotNumber}` };
  const expiryDate = product.prd_tracks_expiry ? line.vencimiento || null : null;
  if (product.prd_tracks_expiry && !expiryDate) return { skip: "el producto maneja vencimiento y la línea no lo trae" };
  if (lotNumber) {
    const key = `${product.prd_id}|${lotNumber}`;
    if (lotExpiry.has(key) && lotExpiry.get(key) !== expiryDate) {
      return { skip: `el lote ${lotNumber} ya existe con vencimiento ${lotExpiry.get(key) ?? "sin fecha"}` };
    }
  }
  return {
    product,
    input: { prdId: product.prd_id, quantity, unitCost: money(line.costo_unitario), vatRate: rate(line.iva), lotNumber, expiryDate, serials: [] },
  };
};

/** Observación de la compra: origen y supuestos (máx. 500). */
const purchaseNotes = (lines) => {
  const sources = [...new Set(lines.map((l) => l.fuente))].join(", ");
  const assumedQty = lines.filter((l) => l.supuestos.includes("cantidad")).length;
  const assumedVat = lines.filter((l) => l.origen_iva.includes("supuesto")).length;
  const parts = [`CARGA DE PRUEBA ${LOAD_DATE} desde el historial de compras (${sources}).`];
  if (assumedQty) parts.push(`Cantidad 2 supuesta en ${assumedQty} línea(s): el libro no la trae.`);
  if (assumedVat) parts.push(`IVA 19% supuesto por el tipo de producto en ${assumedVat} línea(s).`);
  parts.push("Costo sin IVA calculado desde el precio con IVA del historial.");
  const text = parts.join(" ");
  return text.length > 500 ? `${text.slice(0, 497)}...` : text;
};

const run = async () => {
  const admin = await prisma.tbl_users.findFirst({
    where: { pro_id: ADMIN_PROFILE_ID, sta_id: { not: DELETED_STATUS } },
    orderBy: { use_id: "asc" },
    select: { use_id: true, use_email: true },
  });
  if (!admin) throw new Error("No hay un usuario con el perfil Administrador para firmar la carga.");
  const newCtx = () => ({ useId: admin.use_id, ip: "importPurchases", operationId: randomUUID() });

  const products = new Map(
    (
      await prisma.tbl_products.findMany({
        where: { sta_id: { not: DELETED_STATUS } },
        select: { prd_id: true, prd_code: true, pty_id: true, prd_tracks_lot: true, prd_tracks_expiry: true },
      })
    ).map((p) => [p.prd_code, p])
  );
  const lotExpiry = new Map(
    (await prisma.tbl_inventory_lots.findMany({ select: { prd_id: true, lot_number: true, lot_expiry_date: true } }))
      .filter((l) => l.lot_number)
      .map((l) => [`${l.prd_id}|${l.lot_number.toUpperCase()}`, l.lot_expiry_date ? l.lot_expiry_date.toISOString().slice(0, 10) : null])
  );

  // Proveedores: los que faltan se crean; los existentes se reconocen por NIT.
  const supplierIds = new Map(
    (await prisma.tbl_suppliers.findMany({ where: { sta_id: { not: DELETED_STATUS } }, select: { sup_id: true, sup_document_number: true } })).map((s) => [
      s.sup_document_number,
      s.sup_id,
    ])
  );
  const supplierReport = [];
  for (const row of readCsv("compras_2026_proveedores.csv")) {
    if (!row.nit) continue;
    const name = supplierName(row.nombres);
    if (supplierIds.has(row.nit)) {
      supplierReport.push([row.nit, name, "ya existía"]);
      continue;
    }
    const input = {
      idtId: NIT,
      documentNumber: row.nit,
      personType: isCompany(row.nit) ? "LEGAL" : "NATURAL",
      businessName: name,
      address: "SIN DIRECCIÓN",
      munId: MEDELLIN,
    };
    if (DRY_RUN) {
      supplierIds.set(row.nit, -1);
      supplierReport.push([row.nit, name, "se crearía"]);
      continue;
    }
    const { supId } = await saveSupplier({ supId: 0, input, ctx: newCtx(), idempotencyKey: null });
    supplierIds.set(row.nit, supId);
    supplierReport.push([row.nit, name, "creado"]);
  }

  // Facturas: líneas agrupadas por proveedor y número, en orden de fecha.
  const invoices = new Map();
  const report = [];
  for (const line of readCsv("compras_2026_lineas.csv")) {
    const invoice = cleanInvoice(line.factura);
    if (!line.nit) report.push({ line, result: "OMITIDA", detail: "sin NIT del proveedor" });
    else if (!invoice) report.push({ line, result: "OMITIDA", detail: "sin número de factura" });
    else if (invoice.length > 40 || !INVOICE_PATTERN.test(invoice)) report.push({ line, result: "OMITIDA", detail: `número de factura no válido: ${invoice}` });
    else if (line.fecha > LOAD_DATE) report.push({ line, result: "OMITIDA", detail: `fecha futura: ${line.fecha}` });
    else {
      const key = `${line.nit}|${invoice}`;
      if (!invoices.has(key)) invoices.set(key, { nit: line.nit, invoice, date: line.fecha, lines: [] });
      invoices.get(key).lines.push(line);
    }
  }

  const totals = { compras: 0, yaExistian: 0, fallidas: 0 };
  const ordered = [...invoices.values()].sort((a, b) => a.date.localeCompare(b.date) || a.invoice.localeCompare(b.invoice));
  for (const inv of ordered) {
    const supId = supplierIds.get(inv.nit);
    const accepted = [];
    for (const line of inv.lines) {
      const step = planLine(line, products, lotExpiry);
      if (step.skip) report.push({ line, result: "OMITIDA", detail: step.skip });
      else {
        accepted.push({ line, ...step });
        if (step.input.lotNumber) lotExpiry.set(`${step.product.prd_id}|${step.input.lotNumber}`, step.input.expiryDate);
      }
    }
    if (!accepted.length) continue;

    if (supId > 0) {
      const existing = await prisma.tbl_purchases.findFirst({
        where: { sup_id: supId, pur_invoice_number: inv.invoice, sta_id: { not: DELETED_STATUS }, pur_state: { not: STATES.CANCELLED } },
        select: { pur_id: true, pur_state: true },
      });
      if (existing) {
        totals.yaExistian += 1;
        for (const a of accepted) report.push({ line: a.line, result: "YA EXISTÍA", detail: `compra ${existing.pur_id} (${existing.pur_state})` });
        continue;
      }
    }

    const input = {
      supId,
      invoiceNumber: inv.invoice,
      invoiceDate: inv.date,
      notes: purchaseNotes(accepted.map((a) => a.line)),
      lines: accepted.map((a) => a.input),
    };
    if (DRY_RUN) {
      totals.compras += 1;
      for (const a of accepted) report.push({ line: a.line, result: "SE CARGARÍA", detail: "" });
      continue;
    }
    let purId = null;
    try {
      ({ purId } = await savePurchase({ purId: 0, input, canEditPrice: false, ctx: newCtx(), idempotencyKey: null }));
      await confirmPurchase({ purId, ctx: newCtx(), idempotencyKey: randomUUID() });
      totals.compras += 1;
      for (const a of accepted) report.push({ line: a.line, result: "CARGADA", detail: `compra ${purId}` });
    } catch (error) {
      totals.fallidas += 1;
      if (purId) await deletePurchase({ purId, ctx: newCtx() }).catch(() => {});
      for (const a of accepted) report.push({ line: a.line, result: "FALLÓ", detail: `factura ${inv.invoice}: ${error.message}` });
    }
  }

  const header = ["fuente", "fecha", "proveedor", "nit", "factura", "producto", "catalogo_codigo", "cantidad", "lote", "vencimiento", "resultado", "detalle"];
  const lines = report.map(({ line, result, detail }) =>
    [line.fuente, line.fecha, line.proveedor, line.nit, line.factura, line.producto, line.catalogo_codigo, line.cantidad, line.lote, line.vencimiento, result, detail]
      .map(csvCell)
      .join(";")
  );
  if (!DRY_RUN) writeFileSync(`${CARGA}resultado_compras.csv`, `${BOM}${header.map(csvCell).join(";")}\n${lines.join("\n")}\n`, "utf8");

  const byResult = {};
  const byReason = {};
  for (const r of report) {
    byResult[r.result] = (byResult[r.result] ?? 0) + 1;
    if (r.result !== "CARGADA" && r.result !== "SE CARGARÍA") byReason[r.detail.replace(/:.*$/, "")] = (byReason[r.detail.replace(/:.*$/, "")] ?? 0) + 1;
  }
  const created = supplierReport.filter((s) => s[2] !== "ya existía").length;
  console.log(`${DRY_RUN ? "PRUEBA (no se escribió nada). " : ""}Autor: ${admin.use_email}.`);
  console.log(`Proveedores: ${created} ${DRY_RUN ? "por crear" : "creados"}, ${supplierReport.length - created} ya existían.`);
  console.log(`Compras: ${totals.compras} ${DRY_RUN ? "por cargar" : "cargadas y confirmadas"}, ${totals.yaExistian} ya existían, ${totals.fallidas} fallaron.`);
  console.log("Líneas:", byResult);
  console.log("Motivos:", byReason);
};

try {
  await run();
} finally {
  await prisma.$disconnect();
}
