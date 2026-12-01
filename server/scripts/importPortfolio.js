// Carga inicial del portafolio (docs/specs/SPEC_CATALOGO_PRODUCTOS.md, "Carga inicial del portafolio").
// Lee docs/info/carga/productos.json (lo genera docs/info/carga/extraer_portafolio.py) y crea los
// catálogos y los productos POR LOS SERVICES de la aplicación: cada producto pasa por las mismas reglas
// que la pantalla (productsTerms.js, código único, catálogos disponibles) y queda en la bitácora con el
// usuario administrador como autor.
//
// `node scripts/importPortfolio.js` desde server/. Se puede repetir: un catálogo o un producto que ya
// existe (por nombre o por código, entre no eliminados) no se vuelve a crear. El resultado queda en
// docs/info/carga/resultado_carga.csv.
import "../src/bootstrap/loadEnv.js";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CARGA = fileURLToPath(new URL("../../docs/info/carga/", import.meta.url));

const { prisma } = await import("../src/common/configs/prismaClient.js");
const { DELETED_STATUS } = await import("../src/common/constants/status.constants.js");
const { PRODUCT_TYPES } = await import("../src/common/constants/productTypes.constants.js");
const { saveProduct } = await import("../src/modules/admin/products/products.service.js");
const { categoriesConfig, categoriesService } = await import("../src/modules/admin/categories/categories.service.js");
const { brandsConfig, brandsService } = await import("../src/modules/admin/brands/brands.service.js");
const { laboratoriesConfig, laboratoriesService } = await import("../src/modules/admin/laboratories/laboratories.service.js");
const { presentationsConfig, presentationsService } = await import("../src/modules/admin/presentations/presentations.service.js");
const { pharmaceuticalFormsConfig, pharmaceuticalFormsService } = await import("../src/modules/admin/pharmaceuticalForms/pharmaceuticalForms.service.js");
const { administrationRoutesConfig, administrationRoutesService } = await import(
  "../src/modules/admin/administrationRoutes/administrationRoutes.service.js"
);

const ADMIN_PROFILE_ID = 1;
const contextFor = (useId) => ({ useId, ip: "importPortfolio", operationId: randomUUID() });

/** Busca un registro del catálogo por nombre entre no eliminados; si no existe, lo crea con su service. */
const catalogResolver = (config, service, useId) => {
  const cache = new Map();
  const nameColumn = config.fields[0].column;
  let created = 0;
  const resolve = async (name) => {
    if (!name) return null;
    const key = name.toUpperCase();
    if (cache.has(key)) return cache.get(key);
    const existing = await prisma[config.model].findFirst({
      where: { [nameColumn]: key, sta_id: { not: DELETED_STATUS } },
      select: { [config.idColumn]: true },
    });
    let id = existing?.[config.idColumn];
    if (!id) {
      const result = await service.save({ id: 0, values: { name: key, description: null }, ctx: contextFor(useId), idempotencyKey: null });
      id = result[config.idField];
      created += 1;
    }
    cache.set(key, id);
    return id;
  };
  resolve.created = () => created;
  return resolve;
};

const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

const run = async () => {
  const admin = await prisma.tbl_users.findFirst({
    where: { pro_id: ADMIN_PROFILE_ID, sta_id: { not: DELETED_STATUS } },
    orderBy: { use_id: "asc" },
    select: { use_id: true, use_email: true },
  });
  if (!admin) throw new Error("No hay un usuario con el perfil Administrador para firmar la carga.");

  const products = JSON.parse(readFileSync(`${CARGA}productos.json`, "utf8"));
  const category = catalogResolver(categoriesConfig, categoriesService, admin.use_id);
  const brand = catalogResolver(brandsConfig, brandsService, admin.use_id);
  const laboratory = catalogResolver(laboratoriesConfig, laboratoriesService, admin.use_id);
  const presentation = catalogResolver(presentationsConfig, presentationsService, admin.use_id);
  const form = catalogResolver(pharmaceuticalFormsConfig, pharmaceuticalFormsService, admin.use_id);
  const route = catalogResolver(administrationRoutesConfig, administrationRoutesService, admin.use_id);

  const results = [];
  for (const product of products) {
    const type = PRODUCT_TYPES[product.type];
    try {
      const existing = await prisma.tbl_products.findFirst({
        where: { prd_code: product.code, sta_id: { not: DELETED_STATUS } },
        select: { prd_id: true },
      });
      if (existing) {
        results.push({ code: product.code, status: "ya existía", prdId: existing.prd_id, message: "" });
        continue;
      }
      const input = {
        code: product.code,
        name: product.name,
        description: product.description,
        ptyId: type.id,
        catId: await category(product.category),
        braId: await brand(product.brand),
        labId: await laboratory(product.laboratory),
        reference: product.reference,
        sanitaryRegistration: product.sanitaryRegistration,
        usage: product.usage,
        saleUnitPrsId: await presentation(product.saleUnit),
        contentQuantity: product.contentQuantity,
        contentPrsId: product.contentQuantity ? await presentation(product.contentUnit) : null,
        salePrice: product.salePrice,
        hasVat: false,
        vatRate: null,
        tracksLot: product.tracksLot,
        tracksExpiry: product.tracksExpiry,
        isSterile: product.isSterile,
        coldChain: product.coldChain,
        phfId: type.isMedication ? await form(product.pharmaceuticalForm) : null,
        ingredients: type.isMedication ? product.ingredients : [],
        routeIds: type.isMedication ? await Promise.all(product.routes.map((r) => route(r))) : [],
      };
      const { prdId } = await saveProduct({ prdId: 0, input, ctx: contextFor(admin.use_id), idempotencyKey: null });
      results.push({ code: product.code, status: "creado", prdId, message: (product.notes ?? []).join("; ") });
    } catch (err) {
      results.push({ code: product.code, status: "ERROR", prdId: "", message: err.message });
    }
  }

  const header = ["codigo", "estado", "prd_id", "observaciones"];
  const lines = [header.join(";"), ...results.map((r) => [r.code, r.status, r.prdId, r.message].map(csvCell).join(";"))];
  writeFileSync(`${CARGA}resultado_carga.csv`, `\uFEFF${lines.join("\r\n")}\r\n`, "utf8");

  const count = (status) => results.filter((r) => r.status === status).length;
  console.log(`Autor de la carga: ${admin.use_email}.`);
  console.log(
    `Catálogos creados: categorías ${category.created()}, marcas ${brand.created()}, laboratorios ${laboratory.created()}, ` +
      `presentaciones ${presentation.created()}, formas farmacéuticas ${form.created()}, vías ${route.created()}.`
  );
  console.log(`Productos: ${count("creado")} creados, ${count("ya existía")} ya existían, ${count("ERROR")} con error.`);
  for (const r of results.filter((x) => x.status === "ERROR")) console.log(`  ERROR ${r.code}: ${r.message}`);
};

try {
  await run();
} finally {
  await prisma.$disconnect();
}
