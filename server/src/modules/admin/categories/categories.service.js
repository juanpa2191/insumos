// Catálogo de categorías del patrón maestro (DEC-020, docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { createMasterService, defineMaster } from "../../../common/services/master.service.js";

export const categoriesConfig = defineMaster({
  model: "tbl_categories",
  prefix: "cat",
  idField: "catId",
  lockEntity: "CATEGORIA",
  label: "categoría",
  feminine: true,
  routes: { entity: "category", plural: "categories" },
  permissions: PERMISSIONS.admin.categories,
  fields: [
    { name: "name", column: "cat_name", label: "nombre", maxLength: 100, unique: true, filter: true, sortable: true, uppercase: true },
    { name: "description", column: "cat_description", label: "descripción", feminine: true, maxLength: 255, required: false, filter: true },
  ],
  dependents: [{ model: "tbl_products", column: "cat_id", label: "producto(s)" }],
});

export const categoriesService = createMasterService(categoriesConfig);
