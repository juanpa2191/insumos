// Catálogos del patrón maestro: solo lo propio de cada config (DEC-020). El comportamiento común está
// probado en test/common/services/master.service.test.js.
import { jest } from "@jest/globals";
import { createPrismaMock } from "../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const { PERMISSIONS } = await import("../../../src/common/constants/permissions.constants.js");
const { LOCK_ORDER, LOCKABLE } = await import("../../../src/common/services/transaction.service.js");
const { categoriesConfig } = await import("../../../src/modules/admin/categories/categories.service.js");
const { brandsConfig } = await import("../../../src/modules/admin/brands/brands.service.js");
const { laboratoriesConfig } = await import("../../../src/modules/admin/laboratories/laboratories.service.js");
const { presentationsConfig, presentationsService } = await import("../../../src/modules/admin/presentations/presentations.service.js");
const { pharmaceuticalFormsConfig } = await import("../../../src/modules/admin/pharmaceuticalForms/pharmaceuticalForms.service.js");
const { administrationRoutesConfig, administrationRoutesService } = await import(
  "../../../src/modules/admin/administrationRoutes/administrationRoutes.service.js"
);

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const CONFIGS = {
  categories: categoriesConfig,
  brands: brandsConfig,
  laboratories: laboratoriesConfig,
  presentations: presentationsConfig,
  pharmaceuticalForms: pharmaceuticalFormsConfig,
  administrationRoutes: administrationRoutesConfig,
};

describe("configuración de los catálogos", () => {
  it.each(Object.entries(CONFIGS))("%s usa sus permisos y una entidad de bloqueo registrada", (module, config) => {
    expect(config.permissions).toBe(PERMISSIONS.admin[module]);
    expect(LOCK_ORDER).toContain(config.lockEntity);
    expect(LOCKABLE[config.lockEntity]).toEqual({ table: config.model, idColumn: config.idColumn });
  });

  it.each(Object.entries(CONFIGS))("%s: el nombre es único, obligatorio y en mayúsculas", (_module, config) => {
    expect(config.fields[0]).toMatchObject({ name: "name", unique: true, required: true, uppercase: true });
  });

  it("una presentación en uso como contenido no se elimina", async () => {
    prismaMock.tbl_presentations.findUnique.mockResolvedValue({ prs_id: 4, sta_id: 1 });
    prismaMock.tbl_products.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2);
    await expect(presentationsService.remove({ id: 4, ctx })).rejects.toMatchObject({
      statusCode: 409,
      message: "No se puede eliminar la presentación: tiene 2 producto(s) como contenido.",
    });
  });

  it("una vía de administración cuenta solo los productos no eliminados que la usan", async () => {
    prismaMock.tbl_administration_routes.findUnique.mockResolvedValue({ adr_id: 3, sta_id: 1 });
    prismaMock.tbl_product_routes.count.mockResolvedValue(1);
    await expect(administrationRoutesService.changeStatus({ id: 3, staId: 2, ctx })).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.tbl_product_routes.count.mock.calls[0][0].where).toEqual({ adr_id: 3, tbl_products: { sta_id: { not: 3 } } });
  });
});
