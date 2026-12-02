// Monta cada módulo bajo /api/<área>/<módulo> (API_STANDARD). Un módulo nuevo se registra aquí.
import express from "express";
import authRoutes from "./auth/auth.routes.js";
import healthRoutes from "./app/health/health.routes.js";
import generalRoutes from "./app/general/general.routes.js";
import settingsRoutes from "./app/settings/settings.routes.js";
import usersRoutes from "./security/users/users.routes.js";
import profilesRoutes from "./security/profiles/profiles.routes.js";
import permissionsRoutes from "./security/permissions/permissions.routes.js";
import productsRoutes from "./admin/products/products.routes.js";
import categoriesRoutes from "./admin/categories/categories.routes.js";
import brandsRoutes from "./admin/brands/brands.routes.js";
import laboratoriesRoutes from "./admin/laboratories/laboratories.routes.js";
import presentationsRoutes from "./admin/presentations/presentations.routes.js";
import pharmaceuticalFormsRoutes from "./admin/pharmaceuticalForms/pharmaceuticalForms.routes.js";
import administrationRoutesRoutes from "./admin/administrationRoutes/administrationRoutes.routes.js";
import customersRoutes from "./partners/customers/customers.routes.js";
import referencesRoutes from "./partners/references/references.routes.js";
import suppliersRoutes from "./partners/suppliers/suppliers.routes.js";
import purchasesRoutes from "./purchasing/purchases/purchases.routes.js";
import stockRoutes from "./inventory/stock/stock.routes.js";
import salesRoutes from "./sales/sales/sales.routes.js";
import billingDocumentsRoutes from "./billing/documents/documents.routes.js";

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/app/health", healthRoutes);
router.use("/app/settings", settingsRoutes);
router.use("/app", generalRoutes);
router.use("/security/users", usersRoutes);
router.use("/security/profiles", profilesRoutes);
router.use("/security/permissions", permissionsRoutes);
router.use("/admin/products", productsRoutes);
router.use("/admin/categories", categoriesRoutes);
router.use("/admin/brands", brandsRoutes);
router.use("/admin/laboratories", laboratoriesRoutes);
router.use("/admin/presentations", presentationsRoutes);
router.use("/admin/pharmaceuticalForms", pharmaceuticalFormsRoutes);
router.use("/admin/administrationRoutes", administrationRoutesRoutes);
router.use("/partners/customers", customersRoutes);
router.use("/partners/suppliers", suppliersRoutes);
router.use("/partners/references", referencesRoutes);
router.use("/purchasing/purchases", purchasesRoutes);
router.use("/inventory/stock", stockRoutes);
router.use("/sales/sales", salesRoutes);
router.use("/billing/documents", billingDocumentsRoutes);

export default router;
