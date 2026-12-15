// Catálogo único de per_id (ADR-0003, decisión 7). El cliente no tiene copia: lo lee en runtime
// con GET /api/security/permissions/get_catalog.
//
// Un permiso nuevo se agrega aquí, en una migración database/migrations/NNNN_*.sql y en
// server/prisma/seed.js (y se otorga al perfil Administrador en el seed). Los ids no se renumeran
// ni se reutilizan. Rangos: 1-9 app, 10-49 security; los módulos del dominio empiezan en 100.
// La ruta del objeto (security.users.view) es el per_key de tbl_permissions.

export const PERMISSIONS = Object.freeze({
  app: Object.freeze({
    dashboard: Object.freeze({ view: 1, sales: 4 }),
    settings: Object.freeze({ view: 2, edit: 3 }),
  }),
  // Catálogos del dominio (DEC-039, docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
  admin: Object.freeze({
    products: Object.freeze({ view: 100, create: 101, edit: 102, delete: 103, changeStatus: 104, export: 105, editPrice: 106, priceHistory: 107 }),
    categories: Object.freeze({ view: 110, create: 111, edit: 112, delete: 113, changeStatus: 114 }),
    brands: Object.freeze({ view: 120, create: 121, edit: 122, delete: 123, changeStatus: 124 }),
    laboratories: Object.freeze({ view: 130, create: 131, edit: 132, delete: 133, changeStatus: 134 }),
    presentations: Object.freeze({ view: 140, create: 141, edit: 142, delete: 143, changeStatus: 144 }),
    pharmaceuticalForms: Object.freeze({ view: 150, create: 151, edit: 152, delete: 153, changeStatus: 154 }),
    administrationRoutes: Object.freeze({ view: 160, create: 161, edit: 162, delete: 163, changeStatus: 164 }),
  }),
  // Terceros (DEC-039, docs/specs/SPEC_CLIENTES.md). Rango 200-299.
  partners: Object.freeze({
    customers: Object.freeze({ view: 200, create: 201, edit: 202, delete: 203, changeStatus: 204, export: 205 }),
    suppliers: Object.freeze({ view: 210, create: 211, edit: 212, delete: 213, changeStatus: 214, export: 215 }),
  }),
  // Compras (DEC-039, docs/specs/SPEC_COMPRAS.md). Rango 300-399.
  purchasing: Object.freeze({
    purchases: Object.freeze({ view: 300, create: 301, delete: 302, confirm: 303, cancel: 304, export: 305 }),
    // Facturas que llegan por correo (docs/specs/SPEC_FACTURAS_CORREO.md): verlas y registrarlas usan los de compras.
    receivedInvoices: Object.freeze({ discard: 310, reopen: 311 }),
    // Pagos a proveedores con sus soportes (docs/specs/SPEC_PAGOS_PROVEEDORES.md).
    supplierPayments: Object.freeze({ view: 320, create: 321, cancel: 322, export: 323 }),
  }),
  // Inventario (DEC-039, docs/specs/SPEC_COMPRAS.md). Rango 400-499.
  inventory: Object.freeze({
    stock: Object.freeze({ view: 400, export: 401 }),
  }),
  // Ventas (DEC-039, docs/specs/SPEC_VENTAS.md). Rango 500-599.
  sales: Object.freeze({
    sales: Object.freeze({ view: 500, create: 501, delete: 502, dispatch: 503, cancel: 504, export: 505 }),
  }),
  // Cobro (DEC-039, docs/specs/SPEC_COBRO.md). Rango 600-699.
  billing: Object.freeze({
    documents: Object.freeze({ view: 600, issue: 601, cancel: 602, sendEmail: 603, saveNote: 604 }),
  }),
  security: Object.freeze({
    users: Object.freeze({ view: 10, create: 11, edit: 12, delete: 13, changeStatus: 14, assign: 15 }),
    profiles: Object.freeze({ view: 20, create: 21, edit: 22, delete: 23, changeStatus: 24, assign: 25 }),
  }),
});

/** Lista plana [{ perId, perKey }] para comparar con la BD y con el seed. */
export const flattenPermissions = (node = PERMISSIONS, prefix = "") =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "number" ? [{ perId: value, perKey: `${prefix}${key}` }] : flattenPermissions(value, `${prefix}${key}.`)
  );
