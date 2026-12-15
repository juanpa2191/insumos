// Mock de Prisma para los services. $transaction pasa una COPIA del mock (DEC-007): writeAudit
// rechaza el cliente global, así que un service que escriba la bitácora fuera del tx falla aquí.
import { jest } from "@jest/globals";
import { transactionRawMocks } from "./transaction.mock.js";

const MODEL_METHODS = ["findUnique", "findFirst", "findMany", "count", "create", "createMany", "update", "updateMany", "upsert", "deleteMany", "groupBy", "aggregate"];
const MODELS = [
  "tbl_users",
  "tbl_profiles",
  "tbl_status",
  "tbl_pages",
  "tbl_permissions",
  "tbl_profile_permissions",
  "tbl_page_permissions",
  "tbl_user_permissions",
  "tbl_sessions",
  "tbl_login_attempts",
  "tbl_audit_log",
  "tbl_product_types",
  "tbl_categories",
  "tbl_brands",
  "tbl_laboratories",
  "tbl_presentations",
  "tbl_pharmaceutical_forms",
  "tbl_administration_routes",
  "tbl_products",
  "tbl_product_ingredients",
  "tbl_product_routes",
  "tbl_settings",
  "tbl_identity_document_types",
  "tbl_departments",
  "tbl_municipalities",
  "tbl_customers",
  "tbl_customer_addresses",
  "tbl_suppliers",
  "tbl_product_barcodes",
  "tbl_transition_reasons",
  "tbl_purchases",
  "tbl_purchase_lines",
  "tbl_purchase_line_serials",
  "tbl_purchase_status_history",
  "tbl_invoice_mails",
  "tbl_received_invoices",
  "tbl_received_invoice_status_history",
  "tbl_supplier_payments",
  "tbl_supplier_payment_invoices",
  "tbl_supplier_payment_attachments",
  "tbl_supplier_payment_status_history",
  "tbl_inventory_lots",
  "tbl_inventory_movements",
  "tbl_inventory_serials",
  "tbl_supplier_products",
  "tbl_supplier_product_aliases",
  "tbl_sales",
  "tbl_sale_lines",
  "tbl_sale_line_serials",
  "tbl_sale_status_history",
  "tbl_billing_documents",
  "tbl_billing_document_lines",
  "tbl_billing_document_history",
  "tbl_billing_line_serials",
  "tbl_company_images",
  "tbl_email_outbox",
  "tbl_password_resets",
  "tbl_notifications",
  "tbl_push_subscriptions",
];

export const createPrismaMock = () => {
  const mock = { ...transactionRawMocks(), $queryRaw: jest.fn(), $executeRaw: jest.fn() };
  for (const model of MODELS) {
    mock[model] = Object.fromEntries(MODEL_METHODS.map((method) => [method, jest.fn()]));
  }
  mock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  // Sin pagos a proveedores, salvo que el test diga otra cosa (purchasePayments.js lo consulta al cambiar una compra).
  mock.tbl_supplier_payment_invoices.findMany.mockResolvedValue([]);
  mock.$transaction = jest.fn((fn) => fn({ ...mock }));
  return mock;
};
