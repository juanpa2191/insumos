// Seed idempotente (DATABASE_STANDARD, regla 13): repara catálogos de una BD existente con upsert.
// Una instalación nueva los recibe por las migraciones SQL; este archivo debe coincidir con ellas
// (test/prisma/seed.test.js lo verifica contra permissions.constants.js y status.constants.js).
//
// - El perfil Administrador (pro_id = 1) recibe TODOS los permisos que existen (ADR-0003, decisión 8).
// - Los permisos `view` van a todos los perfiles; los de gestión, solo al administrador (ENDPOINT_STANDARD, paso 2).
// - El primer usuario se crea solo si tbl_users está vacía, con SEED_ADMIN_* del .env.
//
// `node prisma/seed.js` o `npm run db:seed`. En desarrollo lo corre server.js al arrancar (DEC-037).
import "../src/bootstrap/loadEnv.js";
import bcrypt from "bcryptjs";
import { pathToFileURL } from "node:url";
import { STATUS } from "../src/common/constants/status.constants.js";
import { flattenPermissions } from "../src/common/constants/permissions.constants.js";
import { PRODUCT_TYPES, productTypeRow } from "../src/common/constants/productTypes.constants.js";
import { SETTINGS } from "../src/common/constants/settings.constants.js";
import { IDENTITY_DOCUMENT_TYPES, identityDocumentTypeRow } from "../src/common/constants/identityDocumentTypes.constants.js";
import { TRANSITION_REASONS, transitionReasonRow } from "../src/common/constants/transitionReasons.constants.js";

export const ADMIN_PROFILE_ID = 1;

export const SEED_PAGES = Object.freeze([
  { pag_id: 1, pag_parent: null, pag_name: "General", pag_url: null, pag_icon: null, pag_order: 1, pag_type: "group" },
  { pag_id: 2, pag_parent: 1, pag_name: "Inicio", pag_url: "/dashboard", pag_icon: "Home", pag_order: 1, pag_type: "item" },
  { pag_id: 10, pag_parent: null, pag_name: "Seguridad", pag_url: null, pag_icon: null, pag_order: 90, pag_type: "group" },
  { pag_id: 11, pag_parent: 10, pag_name: "Usuarios", pag_url: "/security/users", pag_icon: "People", pag_order: 1, pag_type: "item" },
  { pag_id: 12, pag_parent: 10, pag_name: "Perfiles", pag_url: "/security/profiles", pag_icon: "Badge", pag_order: 2, pag_type: "item" },
  // 0015_seed_catalog_pages_permissions.sql
  { pag_id: 3, pag_parent: 1, pag_name: "Parámetros", pag_url: "/app/settings", pag_icon: "Settings", pag_order: 2, pag_type: "item" },
  { pag_id: 100, pag_parent: null, pag_name: "Maestros", pag_url: null, pag_icon: null, pag_order: 40, pag_type: "group" },
  { pag_id: 101, pag_parent: 100, pag_name: "Productos", pag_url: "/admin/products", pag_icon: "Inventory2", pag_order: 1, pag_type: "item" },
  { pag_id: 102, pag_parent: 100, pag_name: "Categorías", pag_url: "/admin/categories", pag_icon: "Category", pag_order: 2, pag_type: "item" },
  { pag_id: 103, pag_parent: 100, pag_name: "Marcas", pag_url: "/admin/brands", pag_icon: "LocalOffer", pag_order: 3, pag_type: "item" },
  { pag_id: 104, pag_parent: 100, pag_name: "Laboratorios", pag_url: "/admin/laboratories", pag_icon: "Science", pag_order: 4, pag_type: "item" },
  { pag_id: 105, pag_parent: 100, pag_name: "Presentaciones", pag_url: "/admin/presentations", pag_icon: "ViewInAr", pag_order: 5, pag_type: "item" },
  { pag_id: 106, pag_parent: 100, pag_name: "Formas farmacéuticas", pag_url: "/admin/pharmaceuticalForms", pag_icon: "Medication", pag_order: 6, pag_type: "item" },
  { pag_id: 107, pag_parent: 100, pag_name: "Vías de administración", pag_url: "/admin/administrationRoutes", pag_icon: "Route", pag_order: 7, pag_type: "item" },
  // 0020_seed_customer_pages_permissions.sql
  { pag_id: 200, pag_parent: 100, pag_name: "Clientes", pag_url: "/partners/customers", pag_icon: "Storefront", pag_order: 8, pag_type: "item" },
  // 0022_seed_supplier_pages_permissions.sql
  { pag_id: 201, pag_parent: 100, pag_name: "Proveedores", pag_url: "/partners/suppliers", pag_icon: "LocalShipping", pag_order: 9, pag_type: "item" },
  // 0025_seed_purchasing_pages_permissions.sql
  { pag_id: 300, pag_parent: null, pag_name: "Operación", pag_url: null, pag_icon: null, pag_order: 20, pag_type: "group" },
  { pag_id: 301, pag_parent: 300, pag_name: "Compras", pag_url: "/purchasing/purchases", pag_icon: "ShoppingCart", pag_order: 1, pag_type: "item" },
  { pag_id: 302, pag_parent: 300, pag_name: "Existencias", pag_url: "/inventory/stock", pag_icon: "Warehouse", pag_order: 3, pag_type: "item" },
  { pag_id: 303, pag_parent: 300, pag_name: "Ventas", pag_url: "/sales/sales", pag_icon: "PointOfSale", pag_order: 4, pag_type: "item" },
  // 0046_create_supplier_payments.sql
  { pag_id: 304, pag_parent: 300, pag_name: "Pagos a proveedores", pag_url: "/purchasing/supplierPayments", pag_icon: "Payments", pag_order: 2, pag_type: "item" },
  // 0032_seed_billing_pages_settings.sql
  { pag_id: 600, pag_parent: null, pag_name: "Cobro", pag_url: null, pag_icon: null, pag_order: 30, pag_type: "group" },
  { pag_id: 601, pag_parent: 600, pag_name: "Documentos de cobro", pag_url: "/billing/documents", pag_icon: "ReceiptLong", pag_order: 1, pag_type: "item" },
]);

/** Permisos de un catálogo del patrón maestro (DEC-020): cinco, con el plural en el nombre. */
const masterPermissions = (base, pagId, module, plural) => [
  { per_id: base, pag_id: pagId, per_key: `admin.${module}.view`, per_name: `Ver ${plural}` },
  { per_id: base + 1, pag_id: pagId, per_key: `admin.${module}.create`, per_name: `Crear ${plural}` },
  { per_id: base + 2, pag_id: pagId, per_key: `admin.${module}.edit`, per_name: `Editar ${plural}` },
  { per_id: base + 3, pag_id: pagId, per_key: `admin.${module}.delete`, per_name: `Eliminar ${plural}` },
  { per_id: base + 4, pag_id: pagId, per_key: `admin.${module}.changeStatus`, per_name: `Activar o desactivar ${plural}` },
];

/** per_key coincide con la ruta en PERMISSIONS; pag_id, la página donde se administra. */
export const SEED_PERMISSIONS = Object.freeze([
  { per_id: 1, pag_id: 2, per_key: "app.dashboard.view", per_name: "Ver inicio" },
  { per_id: 4, pag_id: 2, per_key: "app.dashboard.sales", per_name: "Ver indicadores de ventas" },
  { per_id: 10, pag_id: 11, per_key: "security.users.view", per_name: "Ver usuarios" },
  { per_id: 11, pag_id: 11, per_key: "security.users.create", per_name: "Crear usuarios" },
  { per_id: 12, pag_id: 11, per_key: "security.users.edit", per_name: "Editar usuarios" },
  { per_id: 13, pag_id: 11, per_key: "security.users.delete", per_name: "Eliminar usuarios" },
  { per_id: 14, pag_id: 11, per_key: "security.users.changeStatus", per_name: "Activar o desactivar usuarios" },
  { per_id: 15, pag_id: 11, per_key: "security.users.assign", per_name: "Asignar permisos a usuarios" },
  { per_id: 20, pag_id: 12, per_key: "security.profiles.view", per_name: "Ver perfiles" },
  { per_id: 21, pag_id: 12, per_key: "security.profiles.create", per_name: "Crear perfiles" },
  { per_id: 22, pag_id: 12, per_key: "security.profiles.edit", per_name: "Editar perfiles" },
  { per_id: 23, pag_id: 12, per_key: "security.profiles.delete", per_name: "Eliminar perfiles" },
  { per_id: 24, pag_id: 12, per_key: "security.profiles.changeStatus", per_name: "Activar o desactivar perfiles" },
  { per_id: 25, pag_id: 12, per_key: "security.profiles.assign", per_name: "Asignar permisos a perfiles" },
  // 0015_seed_catalog_pages_permissions.sql
  { per_id: 2, pag_id: 3, per_key: "app.settings.view", per_name: "Ver parámetros" },
  { per_id: 3, pag_id: 3, per_key: "app.settings.edit", per_name: "Editar parámetros" },
  ...masterPermissions(100, 101, "products", "productos"),
  { per_id: 105, pag_id: 101, per_key: "admin.products.export", per_name: "Exportar productos" },
  { per_id: 106, pag_id: 101, per_key: "admin.products.editPrice", per_name: "Cambiar precio de venta y ganancia" },
  { per_id: 107, pag_id: 101, per_key: "admin.products.priceHistory", per_name: "Ver historial de precios" },
  ...masterPermissions(110, 102, "categories", "categorías"),
  ...masterPermissions(120, 103, "brands", "marcas"),
  ...masterPermissions(130, 104, "laboratories", "laboratorios"),
  ...masterPermissions(140, 105, "presentations", "presentaciones"),
  ...masterPermissions(150, 106, "pharmaceuticalForms", "formas farmacéuticas"),
  ...masterPermissions(160, 107, "administrationRoutes", "vías de administración"),
  // 0020_seed_customer_pages_permissions.sql
  { per_id: 200, pag_id: 200, per_key: "partners.customers.view", per_name: "Ver clientes" },
  { per_id: 201, pag_id: 200, per_key: "partners.customers.create", per_name: "Crear clientes" },
  { per_id: 202, pag_id: 200, per_key: "partners.customers.edit", per_name: "Editar clientes" },
  { per_id: 203, pag_id: 200, per_key: "partners.customers.delete", per_name: "Eliminar clientes" },
  { per_id: 204, pag_id: 200, per_key: "partners.customers.changeStatus", per_name: "Activar o desactivar clientes" },
  { per_id: 205, pag_id: 200, per_key: "partners.customers.export", per_name: "Exportar clientes" },
  // 0022_seed_supplier_pages_permissions.sql
  { per_id: 210, pag_id: 201, per_key: "partners.suppliers.view", per_name: "Ver proveedores" },
  { per_id: 211, pag_id: 201, per_key: "partners.suppliers.create", per_name: "Crear proveedores" },
  { per_id: 212, pag_id: 201, per_key: "partners.suppliers.edit", per_name: "Editar proveedores" },
  { per_id: 213, pag_id: 201, per_key: "partners.suppliers.delete", per_name: "Eliminar proveedores" },
  { per_id: 214, pag_id: 201, per_key: "partners.suppliers.changeStatus", per_name: "Activar o desactivar proveedores" },
  { per_id: 215, pag_id: 201, per_key: "partners.suppliers.export", per_name: "Exportar proveedores" },
  // 0025_seed_purchasing_pages_permissions.sql
  { per_id: 300, pag_id: 301, per_key: "purchasing.purchases.view", per_name: "Ver compras" },
  { per_id: 301, pag_id: 301, per_key: "purchasing.purchases.create", per_name: "Registrar compras" },
  { per_id: 302, pag_id: 301, per_key: "purchasing.purchases.delete", per_name: "Eliminar borradores de compras" },
  { per_id: 303, pag_id: 301, per_key: "purchasing.purchases.confirm", per_name: "Confirmar compras" },
  { per_id: 304, pag_id: 301, per_key: "purchasing.purchases.cancel", per_name: "Anular compras" },
  { per_id: 305, pag_id: 301, per_key: "purchasing.purchases.export", per_name: "Exportar compras" },
  { per_id: 310, pag_id: 301, per_key: "purchasing.receivedInvoices.discard", per_name: "Descartar facturas recibidas" },
  { per_id: 311, pag_id: 301, per_key: "purchasing.receivedInvoices.reopen", per_name: "Reabrir facturas recibidas" },
  // 0046_create_supplier_payments.sql
  { per_id: 320, pag_id: 304, per_key: "purchasing.supplierPayments.view", per_name: "Ver pagos a proveedores" },
  { per_id: 321, pag_id: 304, per_key: "purchasing.supplierPayments.create", per_name: "Registrar pagos a proveedores" },
  { per_id: 322, pag_id: 304, per_key: "purchasing.supplierPayments.cancel", per_name: "Anular pagos a proveedores" },
  { per_id: 323, pag_id: 304, per_key: "purchasing.supplierPayments.export", per_name: "Exportar pagos a proveedores" },
  { per_id: 400, pag_id: 302, per_key: "inventory.stock.view", per_name: "Ver existencias" },
  { per_id: 401, pag_id: 302, per_key: "inventory.stock.export", per_name: "Exportar existencias" },
  { per_id: 500, pag_id: 303, per_key: "sales.sales.view", per_name: "Ver ventas" },
  { per_id: 501, pag_id: 303, per_key: "sales.sales.create", per_name: "Registrar ventas" },
  { per_id: 502, pag_id: 303, per_key: "sales.sales.delete", per_name: "Eliminar borradores de ventas" },
  { per_id: 503, pag_id: 303, per_key: "sales.sales.dispatch", per_name: "Despachar ventas" },
  { per_id: 504, pag_id: 303, per_key: "sales.sales.cancel", per_name: "Anular ventas" },
  { per_id: 505, pag_id: 303, per_key: "sales.sales.export", per_name: "Exportar ventas" },
  // 0032_seed_billing_pages_settings.sql
  { per_id: 600, pag_id: 601, per_key: "billing.documents.view", per_name: "Ver documentos de cobro" },
  { per_id: 601, pag_id: 601, per_key: "billing.documents.issue", per_name: "Emitir documentos de cobro" },
  { per_id: 602, pag_id: 601, per_key: "billing.documents.cancel", per_name: "Anular documentos de cobro" },
  // 0034_seed_billing_email_permission.sql
  { per_id: 603, pag_id: 601, per_key: "billing.documents.sendEmail", per_name: "Enviar cuentas de cobro por correo" },
  // 0038_create_billing_notes.sql
  { per_id: 604, pag_id: 601, per_key: "billing.documents.saveNote", per_name: "Preparar notas crédito y débito" },
]);

/** Qué permiso hace visible cada página del menú. */
export const SEED_PAGE_PERMISSIONS = Object.freeze([
  { pag_id: 2, per_id: 1 },
  { pag_id: 11, per_id: 10 },
  { pag_id: 12, per_id: 20 },
  { pag_id: 3, per_id: 2 },
  { pag_id: 101, per_id: 100 },
  { pag_id: 102, per_id: 110 },
  { pag_id: 103, per_id: 120 },
  { pag_id: 104, per_id: 130 },
  { pag_id: 105, per_id: 140 },
  { pag_id: 106, per_id: 150 },
  { pag_id: 107, per_id: 160 },
  { pag_id: 200, per_id: 200 },
  { pag_id: 201, per_id: 210 },
  { pag_id: 301, per_id: 300 },
  { pag_id: 302, per_id: 400 },
  { pag_id: 303, per_id: 500 },
  { pag_id: 304, per_id: 320 },
  { pag_id: 601, per_id: 600 },
]);

const isViewPermission = (perKey) => perKey.endsWith(".view");

/** Devuelve los per_id que no existían antes de este seed. */
const seedCatalogs = async (prisma) => {
  const existing = new Set((await prisma.tbl_permissions.findMany({ select: { per_id: true } })).map((p) => p.per_id));
  for (const status of Object.values(STATUS)) {
    await prisma.tbl_status.upsert({
      where: { sta_id: status.id },
      create: { sta_id: status.id, sta_key: status.key, sta_name: status.name },
      update: { sta_key: status.key, sta_name: status.name },
    });
  }
  // Padres antes que hijos (FK pag_parent).
  for (const page of [...SEED_PAGES].sort((a, b) => (a.pag_parent ?? 0) - (b.pag_parent ?? 0))) {
    await prisma.tbl_pages.upsert({ where: { pag_id: page.pag_id }, create: page, update: page });
  }
  for (const permission of SEED_PERMISSIONS) {
    await prisma.tbl_permissions.upsert({ where: { per_id: permission.per_id }, create: permission, update: permission });
  }
  await prisma.tbl_page_permissions.createMany({ data: [...SEED_PAGE_PERMISSIONS], skipDuplicates: true });
  for (const productType of Object.values(PRODUCT_TYPES)) {
    const row = productTypeRow(productType);
    await prisma.tbl_product_types.upsert({ where: { pty_id: row.pty_id }, create: row, update: row });
  }
  for (const documentType of Object.values(IDENTITY_DOCUMENT_TYPES)) {
    const row = identityDocumentTypeRow(documentType);
    await prisma.tbl_identity_document_types.upsert({ where: { idt_id: row.idt_id }, create: row, update: row });
  }
  for (const reason of Object.values(TRANSITION_REASONS)) {
    const row = transitionReasonRow(reason);
    await prisma.tbl_transition_reasons.upsert({ where: { trr_id: row.trr_id }, create: row, update: row });
  }
  // Parámetros: crea la clave que falte con su valor inicial; nunca pisa el valor que eligió el usuario.
  for (const setting of Object.values(SETTINGS)) {
    await prisma.tbl_settings.upsert({
      where: { set_id: setting.id },
      create: { set_id: setting.id, set_key: setting.key, set_name: setting.name, set_value: setting.defaultValue },
      update: { set_key: setting.key, set_name: setting.name },
    });
  }
  return SEED_PERMISSIONS.map((p) => p.per_id).filter((perId) => !existing.has(perId));
};

const seedProfiles = async (prisma, newPermissionIds) => {
  await prisma.tbl_profiles.upsert({
    where: { pro_id: ADMIN_PROFILE_ID },
    create: { pro_id: ADMIN_PROFILE_ID, pro_name: "Administrador", pro_description: "Acceso total al sistema", sta_id: STATUS.ACTIVE.id },
    update: {},
  });
  // Todo permiso que exista, al administrador.
  await prisma.tbl_profile_permissions.createMany({
    data: SEED_PERMISSIONS.map((p) => ({ pro_id: ADMIN_PROFILE_ID, per_id: p.per_id })),
    skipDuplicates: true,
  });
  // Un `view` NUEVO va a todos los perfiles existentes (decisión explícita por permiso: bajo riesgo).
  // Solo al aparecer: el seed corre en cada arranque de desarrollo y no debe deshacer lo que un
  // administrador quitó después.
  const viewIds = SEED_PERMISSIONS.filter((p) => isViewPermission(p.per_key) && newPermissionIds.includes(p.per_id)).map((p) => p.per_id);
  if (viewIds.length === 0) return;
  const profiles = await prisma.tbl_profiles.findMany({ where: { sta_id: { not: STATUS.DELETED.id } }, select: { pro_id: true } });
  await prisma.tbl_profile_permissions.createMany({
    data: profiles.flatMap((profile) => viewIds.map((perId) => ({ pro_id: profile.pro_id, per_id: perId }))),
    skipDuplicates: true,
  });
};

const seedAdminUser = async (prisma, log) => {
  if ((await prisma.tbl_users.count()) > 0) return;
  const email = (process.env.SEED_ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || "";
  if (!email || password.length < 8) {
    throw new Error("No hay usuarios y faltan SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD (mínimo 8 caracteres) en server/.env.");
  }
  await prisma.tbl_users.create({
    data: {
      use_name: process.env.SEED_ADMIN_NAME || "Administrador",
      use_lastname: process.env.SEED_ADMIN_LASTNAME || "Sistema",
      use_email: email,
      use_password: await bcrypt.hash(password, 10),
      pro_id: ADMIN_PROFILE_ID,
      sta_id: STATUS.ACTIVE.id,
    },
  });
  log(`Usuario administrador creado: ${email} (contraseña en SEED_ADMIN_PASSWORD de server/.env).`);
};

/** Verifica que el seed y las constantes del servidor declaren los mismos permisos. */
export const assertSeedMatchesConstants = () => {
  const fromConstants = new Map(flattenPermissions().map((p) => [p.perId, p.perKey]));
  const mismatches = SEED_PERMISSIONS.filter((p) => fromConstants.get(p.per_id) !== p.per_key).map((p) => p.per_key);
  const missing = [...fromConstants.keys()].filter((perId) => !SEED_PERMISSIONS.some((p) => p.per_id === perId));
  if (mismatches.length || missing.length) {
    throw new Error(`seed.js y permissions.constants.js no coinciden: ${[...mismatches, ...missing].join(", ")}`);
  }
};

export const runSeed = async (prisma, { log = console.log } = {}) => {
  assertSeedMatchesConstants();
  const newPermissionIds = await seedCatalogs(prisma);
  await seedProfiles(prisma, newPermissionIds);
  await seedAdminUser(prisma, log);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { prisma } = await import("../src/common/configs/prismaClient.js");
  try {
    await runSeed(prisma);
    console.log("Seed aplicado.");
  } finally {
    await prisma.$disconnect();
  }
}
