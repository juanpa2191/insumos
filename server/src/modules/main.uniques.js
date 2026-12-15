// Reúne los índices UNIQUE de cada módulo (DEC-036). Un módulo con <módulo>.uniques.js se registra aquí;
// el test de catálogos falla si un archivo queda sin registrar o si un UNIQUE de database/ no está declarado.
import { CORE_UNIQUES, mergeUniques } from "../common/constants/uniqueConstraints.constants.js";
import authUniques from "./auth/auth.uniques.js";
import usersUniques from "./security/users/users.uniques.js";
import profilesUniques from "./security/profiles/profiles.uniques.js";
import permissionsUniques from "./security/permissions/permissions.uniques.js";
import settingsUniques from "./app/settings/settings.uniques.js";
import productsUniques from "./admin/products/products.uniques.js";
import categoriesUniques from "./admin/categories/categories.uniques.js";
import brandsUniques from "./admin/brands/brands.uniques.js";
import laboratoriesUniques from "./admin/laboratories/laboratories.uniques.js";
import presentationsUniques from "./admin/presentations/presentations.uniques.js";
import pharmaceuticalFormsUniques from "./admin/pharmaceuticalForms/pharmaceuticalForms.uniques.js";
import administrationRoutesUniques from "./admin/administrationRoutes/administrationRoutes.uniques.js";
import customersUniques from "./partners/customers/customers.uniques.js";
import suppliersUniques from "./partners/suppliers/suppliers.uniques.js";
import purchasesUniques from "./purchasing/purchases/purchases.uniques.js";
import receivedInvoicesUniques from "./purchasing/receivedInvoices/receivedInvoices.uniques.js";
import supplierPaymentsUniques from "./purchasing/supplierPayments/supplierPayments.uniques.js";
import stockUniques from "./inventory/stock/stock.uniques.js";
import salesUniques from "./sales/sales/sales.uniques.js";
import billingDocumentsUniques from "./billing/documents/documents.uniques.js";
import notificationsUniques from "./app/notifications/notifications.uniques.js";

export const UNIQUES = mergeUniques(CORE_UNIQUES, authUniques, usersUniques, profilesUniques, permissionsUniques, settingsUniques, productsUniques, categoriesUniques, brandsUniques, laboratoriesUniques, presentationsUniques, pharmaceuticalFormsUniques, administrationRoutesUniques, customersUniques, suppliersUniques, purchasesUniques, receivedInvoicesUniques, supplierPaymentsUniques, stockUniques, salesUniques, billingDocumentsUniques, notificationsUniques);
