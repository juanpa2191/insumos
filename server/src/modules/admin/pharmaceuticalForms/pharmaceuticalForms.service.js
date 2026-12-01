// Catálogo de forma farmacéuticas del patrón maestro (DEC-020, docs/specs/SPEC_CATALOGO_PRODUCTOS.md).
import { PERMISSIONS } from "../../../common/constants/permissions.constants.js";
import { createMasterService, defineMaster } from "../../../common/services/master.service.js";

export const pharmaceuticalFormsConfig = defineMaster({
  model: "tbl_pharmaceutical_forms",
  prefix: "phf",
  idField: "phfId",
  lockEntity: "FORMA_FARMACEUTICA",
  label: "forma farmacéutica",
  feminine: true,
  routes: { entity: "pharmaceutical_form", plural: "pharmaceutical_forms" },
  permissions: PERMISSIONS.admin.pharmaceuticalForms,
  fields: [
    { name: "name", column: "phf_name", label: "nombre", maxLength: 100, unique: true, filter: true, sortable: true, uppercase: true },
    { name: "description", column: "phf_description", label: "descripción", feminine: true, maxLength: 255, required: false, filter: true },
  ],
  dependents: [{ model: "tbl_products", column: "phf_id", label: "producto(s)" }],
});

export const pharmaceuticalFormsService = createMasterService(pharmaceuticalFormsConfig);
