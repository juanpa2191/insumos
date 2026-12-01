// Catálogo de marcas del patrón maestro (DEC-020, docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { createMasterService, defineMaster } from "../../../common/services/master.service.js";

export const brandsConfig = defineMaster({
  model: "tbl_brands",
  prefix: "bra",
  idField: "braId",
  lockEntity: "MARCA",
  label: "marca",
  feminine: true,
  routes: { entity: "brand", plural: "brands" },
  permissions: PERMISSIONS.admin.brands,
  fields: [
    { name: "name", column: "bra_name", label: "nombre", maxLength: 100, unique: true, filter: true, sortable: true, uppercase: true },
    { name: "description", column: "bra_description", label: "descripción", feminine: true, maxLength: 255, required: false, filter: true },
  ],
  dependents: [{ model: "tbl_products", column: "bra_id", label: "producto(s)" }],
});

export const brandsService = createMasterService(brandsConfig);
