// Patrón maestro (DEC-020): comportamiento común a todo catálogo. Cada catálogo prueba solo su config.
import { jest } from "@jest/globals";
import { createPrismaMock } from "../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const { defineMaster, createMasterService, masterUniques } = await import("../../../src/common/services/master.service.js");
const { AUDIT_ENTITIES } = await import("../../../src/common/services/audit.service.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";
const PERMISSIONS = { view: 1, create: 2, edit: 3, delete: 4, changeStatus: 5 };

const config = defineMaster({
  model: "tbl_brands",
  prefix: "bra",
  idField: "braId",
  lockEntity: "MARCA",
  label: "marca",
  feminine: true,
  routes: { entity: "brand", plural: "brands" },
  permissions: PERMISSIONS,
  fields: [
    { name: "name", column: "bra_name", label: "nombre", maxLength: 100, unique: true, filter: true, sortable: true, uppercase: true },
    { name: "description", column: "bra_description", label: "descripción", maxLength: 255, required: false, feminine: true },
  ],
  dependents: [{ model: "tbl_products", column: "bra_id", label: "producto(s)" }],
});
const service = createMasterService(config);
const brand = (extra = {}) => ({ bra_id: 2, bra_name: "ZIBOJECT", bra_description: null, sta_id: 1, ...extra });

beforeEach(() => {
  for (const model of ["tbl_brands", "tbl_products"]) for (const fn of Object.values(prismaMock[model])) fn.mockReset();
  prismaMock.tbl_audit_log.createMany.mockClear();
  prismaMock.$queryRawUnsafe.mockClear();
});

describe("defineMaster", () => {
  it("falla al declarar sin lo obligatorio", () => {
    expect(() => defineMaster({ model: "tbl_x" })).toThrow(/falta/);
    expect(() => defineMaster({ ...config, permissions: { view: 1 } })).toThrow(/permiso create/);
  });

  it("arma los mensajes con la concordancia del catálogo", () => {
    expect(config.text.created).toBe("Marca creada.");
    expect(config.text.notFound).toBe("No se encontró la marca.");
  });

  it("declara el mensaje del índice UNIQUE por convención (DEC-036)", () => {
    expect(masterUniques(config)).toEqual({
      messages: { uq_brands_name_active: "Ya existe una marca con ese nombre." },
      internal: ["uq_brands_idempotency_key"],
    });
  });
});

describe("createMasterService", () => {
  it("lista sin eliminados, con filtros en AND y conteo por estado", async () => {
    prismaMock.tbl_brands.findMany.mockResolvedValue([brand()]);
    prismaMock.tbl_brands.count.mockResolvedValue(1);
    prismaMock.tbl_brands.groupBy.mockResolvedValue([{ sta_id: 1, _count: { _all: 1 } }]);
    const result = await service.pagination({ name: "zib", first: 0, rows: 10 });
    const where = prismaMock.tbl_brands.findMany.mock.calls[0][0].where;
    expect(where).toEqual({ AND: [{ sta_id: { not: 3 } }, { bra_name: { contains: "zib" } }] });
    expect(result.results[0]).toMatchObject({ braId: 2, name: "ZIBOJECT", staId: 1, statusName: "Activo" });
    expect(result.statusCounts).toEqual({ 1: 1 });
  });

  it("crea con la clave de idempotencia, el autor de la sesión y estado activo", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(null);
    prismaMock.tbl_brands.findFirst.mockResolvedValue(null);
    prismaMock.tbl_brands.create.mockResolvedValue({ bra_id: 7 });
    const result = await service.save({ id: 0, values: { name: "DISPOCOL", description: "" }, ctx, idempotencyKey: KEY });
    expect(result).toEqual({ message: "Marca creada.", braId: 7 });
    expect(prismaMock.tbl_brands.create.mock.calls[0][0].data).toMatchObject({
      bra_name: "DISPOCOL",
      bra_description: null,
      sta_id: 1,
      bra_create_by: 1,
      bra_idempotency_key: KEY,
    });
  });

  it("nombre duplicado entre no eliminados: 409 con el mensaje del catálogo", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(null);
    prismaMock.tbl_brands.findFirst.mockResolvedValue({ bra_id: 9 });
    await expect(service.save({ id: 0, values: { name: "ZIBOJECT" }, ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Ya existe una marca con ese nombre.",
    });
  });

  it("edita bloqueando primero, sin tocar el estado", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand());
    prismaMock.tbl_brands.findFirst.mockResolvedValue(null);
    prismaMock.tbl_brands.update.mockResolvedValue({});
    await service.save({ id: 2, values: { name: "ZIBOJECT", description: "Jeringas" }, ctx });
    expect(prismaMock.$queryRawUnsafe.mock.calls[0][0]).toMatch(/tbl_brands .*FOR UPDATE/);
    expect(prismaMock.tbl_brands.update.mock.calls[0][0].data).not.toHaveProperty("sta_id");
  });

  it("sin config.audit no escribe la bitácora", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand());
    prismaMock.tbl_brands.findFirst.mockResolvedValue(null);
    await service.save({ id: 2, values: { name: "OTRA" }, ctx });
    expect(prismaMock.tbl_audit_log.createMany).not.toHaveBeenCalled();
  });

  it("con config.audit escribe solo lo que cambió", async () => {
    const audited = createMasterService(defineMaster({ ...config, audit: { entity: AUDIT_ENTITIES.PRODUCT } }));
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand());
    prismaMock.tbl_brands.findFirst.mockResolvedValue(null);
    await audited.save({ id: 2, values: { name: "ZIBOJECT", description: "Nueva" }, ctx });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data.map((r) => r.aud_field)).toEqual(["bra_description"]);
  });

  it("desactivar con dependientes: 409 con cuántos y de qué", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand());
    prismaMock.tbl_products.count.mockResolvedValue(3);
    await expect(service.changeStatus({ id: 2, staId: 2, ctx })).rejects.toMatchObject({
      statusCode: 409,
      message: "No se puede desactivar la marca: tiene 3 producto(s).",
    });
    expect(prismaMock.tbl_products.count.mock.calls[0][0].where).toEqual({ bra_id: 2, sta_id: { not: 3 } });
  });

  it("activar no cuenta dependientes", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand({ sta_id: 2 }));
    await expect(service.changeStatus({ id: 2, staId: 1, ctx })).resolves.toEqual({ message: "Marca activada." });
    expect(prismaMock.tbl_products.count).not.toHaveBeenCalled();
  });

  it("eliminar llena las columnas de eliminación (DEC-006)", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand());
    prismaMock.tbl_products.count.mockResolvedValue(0);
    await service.remove({ id: 2, ctx });
    expect(prismaMock.tbl_brands.update.mock.calls[0][0].data).toMatchObject({ sta_id: 3, bra_delete_by: 1, bra_delete_at: expect.any(Date) });
  });

  it("eliminar lo ya eliminado: 404", async () => {
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand({ sta_id: 3 }));
    await expect(service.remove({ id: 2, ctx })).rejects.toMatchObject({ statusCode: 404, message: "No se encontró la marca." });
  });

  it("un dependiente por tabla puente cuenta solo los padres no eliminados", async () => {
    const routesConfig = defineMaster({ ...config, dependents: [{ model: "tbl_products", column: "bra_id", label: "x", through: "tbl_parent" }] });
    prismaMock.tbl_brands.findUnique.mockResolvedValue(brand());
    prismaMock.tbl_products.count.mockResolvedValue(0);
    await createMasterService(routesConfig).remove({ id: 2, ctx });
    expect(prismaMock.tbl_products.count.mock.calls[0][0].where).toEqual({ bra_id: 2, tbl_parent: { sta_id: { not: 3 } } });
  });

  it("el selector trae activos más el incluido", async () => {
    prismaMock.tbl_brands.findMany.mockResolvedValue([{ bra_id: 2, bra_name: "ZIBOJECT", sta_id: 1 }]);
    const rows = await service.select({ includeId: 5 });
    expect(prismaMock.tbl_brands.findMany.mock.calls[0][0].where).toEqual({ OR: [{ sta_id: 1 }, { bra_id: 5, sta_id: { not: 3 } }] });
    expect(rows).toEqual([{ value: 2, label: "ZIBOJECT", staId: 1 }]);
  });
});
