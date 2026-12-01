import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/admin/products/products.service.js");
const { PRODUCT_TYPES } = await import("../../../../src/common/constants/productTypes.constants.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";

const input = (extra = {}) => ({
  code: "35",
  name: "OMEPRAZOL SÓDICO 40MG",
  ptyId: PRODUCT_TYPES.MEDICATION.id,
  catId: 1,
  saleUnitPrsId: 2,
  usage: "HUMAN",
  salePrice: "5000",
  hasVat: false,
  tracksLot: true,
  tracksExpiry: true,
  phfId: 4,
  ingredients: [{ name: "OMEPRAZOL", concentration: "40 MG" }],
  routeIds: [1],
  ...extra,
});

const stored = (extra = {}) => ({
  prd_id: 9,
  prd_code: "35",
  prd_name: "OMEPRAZOL SÓDICO 40MG",
  prd_description: null,
  pty_id: PRODUCT_TYPES.MEDICATION.id,
  cat_id: 1,
  bra_id: null,
  lab_id: null,
  prd_reference: null,
  prd_sanitary_registration: null,
  prd_usage: "HUMAN",
  prd_sale_unit_prs_id: 2,
  prd_content_quantity: null,
  prd_content_prs_id: null,
  prd_sale_price: new Prisma.Decimal("5000"),
  prd_has_vat: false,
  prd_vat_rate: null,
  prd_tracks_lot: true,
  prd_tracks_expiry: true,
  prd_is_sterile: false,
  prd_cold_chain: false,
  phf_id: 4,
  sta_id: 1,
  tbl_product_ingredients: [{ pin_name: "OMEPRAZOL", pin_concentration: "40 MG", pin_order: 1 }],
  tbl_product_routes: [{ adr_id: 1, tbl_administration_routes: { adr_name: "INTRAVENOSA" } }],
  ...extra,
});

/** Todos los catálogos referenciados existen y están activos. */
const catalogsAvailable = (status = 1) => {
  const models = {
    tbl_categories: "cat_id",
    tbl_brands: "bra_id",
    tbl_laboratories: "lab_id",
    tbl_presentations: "prs_id",
    tbl_pharmaceutical_forms: "phf_id",
    tbl_administration_routes: "adr_id",
  };
  for (const [model, column] of Object.entries(models)) {
    prismaMock[model].findMany.mockImplementation(({ where }) => Promise.resolve(where[column].in.map((id) => ({ [column]: id, sta_id: status }))));
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  catalogsAvailable();
});

const lockedTables = () => prismaMock.$queryRawUnsafe.mock.calls.map((call) => call[0].match(/FROM (\w+)/)[1]);

describe("products.service.saveProduct", () => {
  it("crea bloqueando los catálogos que referencia, con sus hijos y la bitácora", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(null);
    prismaMock.tbl_products.findFirst.mockResolvedValue(null);
    prismaMock.tbl_products.create.mockResolvedValue({ prd_id: 9 });
    const result = await service.saveProduct({ prdId: 0, input: input(), ctx, idempotencyKey: KEY });
    expect(result).toEqual({ message: "Producto creado.", prdId: 9 });
    expect(lockedTables()).toEqual(["tbl_categories", "tbl_presentations", "tbl_pharmaceutical_forms", "tbl_administration_routes"]);
    expect(prismaMock.tbl_products.create.mock.calls[0][0].data).toMatchObject({ prd_code: "35", sta_id: 1, prd_create_by: 1, prd_idempotency_key: KEY });
    expect(prismaMock.tbl_product_ingredients.createMany.mock.calls[0][0].data).toEqual([
      { prd_id: 9, pin_name: "OMEPRAZOL", pin_concentration: "40 MG", pin_order: 1 },
    ]);
    expect(prismaMock.tbl_product_routes.createMany.mock.calls[0][0].data).toEqual([{ prd_id: 9, adr_id: 1 }]);
    const fields = prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data.map((r) => r.aud_field);
    expect(fields).toEqual(expect.arrayContaining(["prd_code", "prd_sale_price", "ingredients", "routes"]));
  });

  it("un catálogo inactivo no se asigna a un producto nuevo: 400", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(null);
    catalogsAvailable(2);
    await expect(service.saveProduct({ prdId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "La categoría seleccionada no está disponible. Elige otra.",
    });
  });

  it("código repetido entre no eliminados: 409", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(null);
    prismaMock.tbl_products.findFirst.mockResolvedValue({ prd_id: 3 });
    await expect(service.saveProduct({ prdId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Ya existe un producto con ese código.",
    });
  });

  it("editar bloquea el producto primero y no permite cambiar el tipo", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(stored());
    const supply = input({ ptyId: PRODUCT_TYPES.MEDICAL_SUPPLY.id, phfId: null, ingredients: [], routeIds: [] });
    await expect(service.saveProduct({ prdId: 9, input: supply, ctx })).rejects.toMatchObject({ statusCode: 400 });
    expect(lockedTables()[0]).toBe("tbl_products");
  });

  it("editar conserva un catálogo que se desactivó después y sincroniza las vías por diferencia", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_products.findFirst.mockResolvedValue(null);
    catalogsAvailable(2);
    prismaMock.tbl_administration_routes.findMany.mockResolvedValue([{ adr_id: 1, sta_id: 2 }, { adr_id: 3, sta_id: 1 }]);
    await service.saveProduct({ prdId: 9, input: input({ routeIds: [1, 3] }), ctx });
    expect(prismaMock.tbl_product_routes.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.tbl_product_routes.createMany.mock.calls[0][0].data).toEqual([{ prd_id: 9, adr_id: 3 }]);
  });

  it("un cambio de precio queda en la bitácora con el valor anterior y el nuevo", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_products.findFirst.mockResolvedValue(null);
    await service.saveProduct({ prdId: 9, input: input({ salePrice: "5200" }), ctx });
    const rows = prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data;
    expect(rows).toEqual([expect.objectContaining({ aud_field: "prd_sale_price", aud_old_value: "5000.00", aud_new_value: "5200.00" })]);
  });

  it("guardar sin cambios no escribe la bitácora", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_products.findFirst.mockResolvedValue(null);
    await service.saveProduct({ prdId: 9, input: input(), ctx });
    expect(prismaMock.tbl_audit_log.createMany).not.toHaveBeenCalled();
  });
});

describe("products.service: estado y eliminación", () => {
  it("eliminar llena las columnas de eliminación (DEC-006)", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(stored());
    await service.deleteProduct({ prdId: 9, ctx });
    expect(prismaMock.tbl_products.update.mock.calls[0][0].data).toMatchObject({ sta_id: 3, prd_delete_by: 1, prd_delete_at: expect.any(Date) });
  });

  it("eliminar lo ya eliminado: 404", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(stored({ sta_id: 3 }));
    await expect(service.deleteProduct({ prdId: 9, ctx })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("desactivar audita el cambio de estado", async () => {
    prismaMock.tbl_products.findUnique.mockResolvedValue(stored());
    await expect(service.changeStatusProduct({ prdId: 9, staId: 2, ctx })).resolves.toEqual({ message: "Producto desactivado." });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_field: "sta_id", aud_new_value: "2" });
  });
});

describe("products.service: listado y reporte", () => {
  it("los filtros van en AND y el precio sale como texto", async () => {
    prismaMock.tbl_products.findMany.mockResolvedValue([stored()]);
    prismaMock.tbl_products.count.mockResolvedValue(1);
    prismaMock.tbl_products.groupBy.mockResolvedValue([]);
    const result = await service.paginationProducts({ code: "35", ptyId: 2, usage: "HUMAN" });
    expect(prismaMock.tbl_products.findMany.mock.calls[0][0].where).toEqual({
      AND: [{ sta_id: { not: 3 } }, { prd_code: { contains: "35" } }, { pty_id: 2 }, { prd_usage: "HUMAN" }],
    });
    expect(result.results[0]).toMatchObject({ prdId: 9, salePrice: "5000.00", typeName: "Medicamento", usageName: "Humano" });
  });

  it("el reporte usa los mismos filtros y responde un xlsx", async () => {
    prismaMock.tbl_products.count.mockResolvedValue(1);
    prismaMock.tbl_products.findMany.mockResolvedValue([stored()]);
    const file = await service.exportProducts({ format: "xlsx", ptyId: 2 });
    expect(prismaMock.tbl_products.findMany.mock.calls[0][0].where).toEqual({ AND: [{ sta_id: { not: 3 } }, { pty_id: 2 }] });
    expect(file.fileName).toMatch(/^productos_\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(file.buffer.subarray(0, 2).toString()).toBe("PK");
  });

  it("los tipos de producto salen con sus indicadores", () => {
    const types = service.getProductTypes();
    expect(types).toHaveLength(7);
    expect(types.find((t) => t.key === "EQUIPMENT")).toMatchObject({ usesSerial: true, isMedication: false });
  });
});

describe("products.service.getProductFilterOptions (DEC-040)", () => {
  it("cada desplegable se calcula con los demás filtros, sin el suyo", async () => {
    prismaMock.tbl_products.groupBy.mockImplementation(({ by }) =>
      Promise.resolve(
        {
          pty_id: [{ pty_id: 2, _count: { _all: 5 } }],
          cat_id: [{ cat_id: 8, _count: { _all: 5 } }],
          prd_usage: [{ prd_usage: "HUMAN", _count: { _all: 5 } }],
        }[by[0]]
      )
    );
    prismaMock.tbl_categories.findMany.mockResolvedValue([{ cat_id: 8, cat_name: "LÍQUIDOS" }]);
    const options = await service.getProductFilterOptions({ ptyId: 2, catId: 8, first: 0, rows: 10 });
    const whereOf = (column) => prismaMock.tbl_products.groupBy.mock.calls.find((c) => c[0].by[0] === column)[0].where;
    expect(whereOf("pty_id")).toEqual({ AND: [{ sta_id: { not: 3 } }, { cat_id: 8 }] });
    expect(whereOf("cat_id")).toEqual({ AND: [{ sta_id: { not: 3 } }, { pty_id: 2 }] });
    expect(options).toEqual({
      ptyId: [{ value: 2, label: "Medicamento", count: 5 }],
      catId: [{ value: 8, label: "LÍQUIDOS", count: 5 }],
      usage: [{ value: "HUMAN", label: "Humano", count: 5 }],
    });
  });
});
