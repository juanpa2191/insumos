// Catálogo de vía de administracións del patrón maestro (DEC-020, docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { createMasterService, defineMaster } from "../../../common/services/master.service.js";

export const administrationRoutesConfig = defineMaster({
  model: "tbl_administration_routes",
  prefix: "adr",
  idField: "adrId",
  lockEntity: "VIA_ADMINISTRACION",
  label: "vía de administración",
  feminine: true,
  routes: { entity: "administration_route", plural: "administration_routes" },
  permissions: PERMISSIONS.admin.administrationRoutes,
  fields: [
    { name: "name", column: "adr_name", label: "nombre", maxLength: 100, unique: true, filter: true, sortable: true, uppercase: true },
    { name: "description", column: "adr_description", label: "descripción", feminine: true, maxLength: 255, required: false, filter: true },
  ],
  dependents: [{ model: "tbl_product_routes", column: "adr_id", label: "producto(s)", through: "tbl_products" }],
});

export const administrationRoutesService = createMasterService(administrationRoutesConfig);
