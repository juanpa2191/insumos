// Copia de los proveedores de una BD a otra (por ejemplo, de desarrollo a producción), en dos pasos:
//
// 1. `node scripts/importSuppliers.js --export` lee los proveedores no eliminados de la BD de DATABASE_URL
//    y los escribe en docs/info/carga/proveedores.json.
// 2. Con DATABASE_URL apuntando a la otra BD: `node scripts/importSuppliers.js --dry-run` revisa sin escribir
//    y `node scripts/importSuppliers.js` los crea POR EL SERVICE (saveSupplier): mismas reglas que la
//    pantalla (documento, DV calculado, municipio) y bitácora con el administrador como autor.
//
// Se puede repetir: un proveedor con el mismo número de documento (no eliminado) no se vuelve a crear.
// Solo proveedores: sin compras ni existencias (la carga de compras es de prueba, ver importPurchases.js).
import "../src/bootstrap/loadEnv.js";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = fileURLToPath(new URL("../../docs/info/carga/proveedores.json", import.meta.url));
const EXPORT = process.argv.includes("--export");
const DRY_RUN = process.argv.includes("--dry-run");
const ADMIN_PROFILE_ID = 1;

const { prisma } = await import("../src/common/configs/prismaClient.js");
const { DELETED_STATUS } = await import("../src/common/constants/status.constants.js");
const { saveSupplier } = await import("../src/modules/partners/suppliers/suppliers.service.js");

const exportSuppliers = async () => {
  const rows = await prisma.tbl_suppliers.findMany({
    where: { sta_id: { not: DELETED_STATUS } },
    orderBy: { sup_id: "asc" },
    select: {
      idt_id: true,
      sup_document_number: true,
      sup_person_type: true,
      sup_business_name: true,
      sup_trade_name: true,
      sup_phone: true,
      sup_email: true,
      sup_address: true,
      mun_id: true,
    },
  });
  const suppliers = rows.map((r) => ({
    idtId: r.idt_id,
    documentNumber: r.sup_document_number,
    personType: r.sup_person_type,
    businessName: r.sup_business_name,
    tradeName: r.sup_trade_name,
    phone: r.sup_phone,
    email: r.sup_email,
    address: r.sup_address,
    munId: r.mun_id,
  }));
  writeFileSync(FILE, `${JSON.stringify(suppliers, null, 2)}\n`, "utf8");
  console.log(`Exportados ${suppliers.length} proveedores a docs/info/carga/proveedores.json.`);
};

const importSuppliers = async () => {
  const admin = await prisma.tbl_users.findFirst({
    where: { pro_id: ADMIN_PROFILE_ID, sta_id: { not: DELETED_STATUS } },
    orderBy: { use_id: "asc" },
    select: { use_id: true, use_email: true },
  });
  if (!admin) throw new Error("No hay un usuario con el perfil Administrador para firmar la carga.");

  const existing = new Set(
    (await prisma.tbl_suppliers.findMany({ where: { sta_id: { not: DELETED_STATUS } }, select: { sup_document_number: true } })).map(
      (s) => s.sup_document_number
    )
  );
  const totals = { created: 0, existed: 0, failed: 0 };
  for (const input of JSON.parse(readFileSync(FILE, "utf8"))) {
    if (existing.has(input.documentNumber)) {
      totals.existed += 1;
      continue;
    }
    if (DRY_RUN) {
      totals.created += 1;
      continue;
    }
    try {
      const ctx = { useId: admin.use_id, ip: "importSuppliers", operationId: randomUUID() };
      await saveSupplier({ supId: 0, input, ctx, idempotencyKey: null });
      existing.add(input.documentNumber);
      totals.created += 1;
    } catch (err) {
      totals.failed += 1;
      console.log(`  ERROR ${input.documentNumber} ${input.businessName}: ${err.message}`);
    }
  }
  console.log(`${DRY_RUN ? "PRUEBA (no se escribió nada). " : ""}Autor: ${admin.use_email}.`);
  console.log(`Proveedores: ${totals.created} ${DRY_RUN ? "por crear" : "creados"}, ${totals.existed} ya existían, ${totals.failed} con error.`);
};

try {
  await (EXPORT ? exportSuppliers() : importSuppliers());
} finally {
  await prisma.$disconnect();
}
