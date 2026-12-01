// Catálogo de laboratorios del patrón maestro (DEC-020, docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { createMasterService, defineMaster } from "../../../common/services/master.service.js";

export const laboratoriesConfig = defineMaster({
  model: "tbl_laboratories",
  prefix: "lab",
  idField: "labId",
  lockEntity: "LABORATORIO",
  label: "laboratorio",
  feminine: false,
  routes: { entity: "laboratory", plural: "laboratories" },
  permissions: PERMISSIONS.admin.laboratories,
  fields: [
    { name: "name", column: "lab_name", label: "nombre", maxLength: 100, unique: true, filter: true, sortable: true, uppercase: true },
    { name: "description", column: "lab_description", label: "descripción", feminine: true, maxLength: 255, required: false, filter: true },
  ],
  dependents: [{ model: "tbl_products", column: "lab_id", label: "producto(s)" }],
});

export const laboratoriesService = createMasterService(laboratoriesConfig);
