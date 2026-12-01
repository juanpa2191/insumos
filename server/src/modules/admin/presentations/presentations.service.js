// Catálogo de presentacións del patrón maestro (DEC-020, docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { createMasterService, defineMaster } from "../../../common/services/master.service.js";

export const presentationsConfig = defineMaster({
  model: "tbl_presentations",
  prefix: "prs",
  idField: "prsId",
  lockEntity: "PRESENTACION",
  label: "presentación",
  feminine: true,
  routes: { entity: "presentation", plural: "presentations" },
  permissions: PERMISSIONS.admin.presentations,
  fields: [
    { name: "name", column: "prs_name", label: "nombre", maxLength: 100, unique: true, filter: true, sortable: true, uppercase: true },
    { name: "description", column: "prs_description", label: "descripción", feminine: true, maxLength: 255, required: false, filter: true },
  ],
  dependents: [
    { model: "tbl_products", column: "prd_sale_unit_prs_id", label: "producto(s) como unidad de venta" },
    { model: "tbl_products", column: "prd_content_prs_id", label: "producto(s) como contenido" },
  ],
});

export const presentationsService = createMasterService(presentationsConfig);
