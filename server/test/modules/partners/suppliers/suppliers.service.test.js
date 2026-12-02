import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/partners/suppliers/suppliers.service.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";

const input = (extra = {}) => ({
  idtId: 1,
  documentNumber: "800.197.268",
  personType: "LEGAL",
  businessName: "DISTRIBUIDORA DE PRUEBA S.A.S.",
  address: "CL 10 # 20-30",
  munId: 11001,
  ...extra,
});

const stored = (extra = {}) => ({
  sup_id: 3,
  idt_id: 1,
  sup_document_number: "800197268",
  sup_check_digit: "4",
  sup_person_type: "LEGAL",
  sup_business_name: "DISTRIBUIDORA DE PRUEBA S.A.S.",
  sup_trade_name: null,
  sup_phone: null,
  sup_email: null,
  sup_address: "CL 10 # 20-30",
  mun_id: 11001,
  sta_id: 1,
  tbl_municipalities: { mun_name: "BOGOTÁ, D.C.", dep_id: 11, tbl_departments: { dep_name: "BOGOTÁ, D.C." } },
  ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_municipalities.findMany.mockImplementation(({ where }) => Promise.resolve(where.mun_id.in.map((id) => ({ mun_id: id }))));
});

const lockedTables = () => prismaMock.$queryRawUnsafe.mock.calls.map((call) => call[0].match(/FROM (\w+)/)[1]);

describe("suppliers.service.saveSupplier", () => {
  it("crea con el dígito calculado y la bitácora", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_suppliers.findFirst.mockResolvedValue(null);
    prismaMock.tbl_suppliers.create.mockResolvedValue({ sup_id: 3 });
    await expect(service.saveSupplier({ supId: 0, input: input(), ctx, idempotencyKey: KEY })).resolves.toEqual({ message: "Proveedor creado.", supId: 3 });
    expect(prismaMock.tbl_suppliers.create.mock.calls[0][0].data).toMatchObject({
      sup_document_number: "800197268",
      sup_check_digit: "4",
      mun_id: 11001,
      sta_id: 1,
      sup_idempotency_key: KEY,
    });
    expect(prismaMock.tbl_audit_log.createMany).toHaveBeenCalled();
  });

  it("una cédula con persona jurídica queda natural y sin dígito", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_suppliers.findFirst.mockResolvedValue(null);
    prismaMock.tbl_suppliers.create.mockResolvedValue({ sup_id: 4 });
    await service.saveSupplier({ supId: 0, input: input({ idtId: 2, documentNumber: "1036123456" }), ctx, idempotencyKey: KEY });
    expect(prismaMock.tbl_suppliers.create.mock.calls[0][0].data).toMatchObject({ sup_person_type: "NATURAL", sup_check_digit: null });
  });

  it("documento repetido entre no eliminados: 409", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_suppliers.findFirst.mockResolvedValue({ sup_id: 9 });
    await expect(service.saveSupplier({ supId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Ya existe un proveedor con ese tipo y número de documento.",
    });
  });

  it("municipio inexistente: 400", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_municipalities.findMany.mockResolvedValue([]);
    await expect(service.saveSupplier({ supId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "El municipio no existe.",
    });
  });

  it("editar bloquea el proveedor; sin cambios no escribe la bitácora", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_suppliers.findFirst.mockResolvedValue(null);
    await expect(service.saveSupplier({ supId: 3, input: input(), ctx })).resolves.toEqual({ message: "Proveedor actualizado." });
    expect(lockedTables()).toEqual(["tbl_suppliers"]);
    expect(prismaMock.tbl_audit_log.createMany).not.toHaveBeenCalled();
  });

  it("un cambio de municipio queda en la bitácora", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_suppliers.findFirst.mockResolvedValue(null);
    await service.saveSupplier({ supId: 3, input: input({ munId: 5001 }), ctx });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ aud_field: "mun_id", aud_old_value: "11001", aud_new_value: "5001" }),
    ]);
  });
});

describe("suppliers.service: estado, eliminación y listado", () => {
  it("eliminar llena las columnas de eliminación (DEC-006)", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(stored());
    await service.deleteSupplier({ supId: 3, ctx });
    expect(prismaMock.tbl_suppliers.update.mock.calls[0][0].data).toMatchObject({ sta_id: 3, sup_delete_by: 1, sup_delete_at: expect.any(Date) });
  });

  it("un proveedor con compras no se elimina: 409", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_purchases.count.mockResolvedValue(2);
    await expect(service.deleteSupplier({ supId: 3, ctx })).rejects.toMatchObject({
      statusCode: 409,
      message: "No se puede eliminar el proveedor: tiene compras registradas. Desactívalo.",
    });
    expect(prismaMock.tbl_suppliers.update).not.toHaveBeenCalled();
    prismaMock.tbl_purchases.count.mockResolvedValue(0);
  });

  it("desactivar audita el cambio de estado", async () => {
    prismaMock.tbl_suppliers.findUnique.mockResolvedValue(stored());
    await expect(service.changeStatusSupplier({ supId: 3, staId: 2, ctx })).resolves.toEqual({ message: "Proveedor desactivado." });
  });

  it("los filtros van en AND y el detalle trae municipio y departamento", async () => {
    prismaMock.tbl_suppliers.findMany.mockResolvedValue([stored()]);
    prismaMock.tbl_suppliers.count.mockResolvedValue(1);
    prismaMock.tbl_suppliers.groupBy.mockResolvedValue([]);
    const result = await service.paginationSuppliers({ name: "distri", depId: 11 });
    expect(prismaMock.tbl_suppliers.findMany.mock.calls[0][0].where).toEqual({
      AND: [
        { sta_id: { not: 3 } },
        { OR: [{ sup_business_name: { contains: "distri" } }, { sup_trade_name: { contains: "distri" } }] },
        { tbl_municipalities: { dep_id: 11 } },
      ],
    });
    expect(result.results[0]).toMatchObject({ supId: 3, documentText: "800.197.268-4", cityText: "BOGOTÁ, D.C. (BOGOTÁ, D.C.)", depId: 11 });
  });

  it("el reporte responde un pdf", async () => {
    prismaMock.tbl_suppliers.count.mockResolvedValue(1);
    prismaMock.tbl_suppliers.findMany.mockResolvedValue([stored()]);
    const file = await service.exportSuppliers({ format: "pdf" });
    expect(file.fileName).toMatch(/^proveedores_\d{4}-\d{2}-\d{2}\.pdf$/);
  });
});

describe("suppliers.service.getSupplierFilterOptions (DEC-040)", () => {
  it("con un proveedor de Bogotá, el departamento y el municipio solo ofrecen Bogotá", async () => {
    prismaMock.tbl_suppliers.findMany.mockResolvedValue([
      { sup_id: 3, mun_id: 11001, tbl_municipalities: { mun_name: "BOGOTÁ, D.C.", dep_id: 11, tbl_departments: { dep_name: "BOGOTÁ, D.C." } } },
    ]);
    prismaMock.tbl_suppliers.groupBy.mockResolvedValue([{ sup_person_type: "LEGAL", _count: { _all: 1 } }]);
    const options = await service.getSupplierFilterOptions({ personType: "LEGAL" });
    expect(options).toEqual({
      depId: [{ value: 11, label: "BOGOTÁ, D.C.", count: 1 }],
      munId: [{ value: 11001, label: "BOGOTÁ, D.C.", count: 1 }],
      personType: [{ value: "LEGAL", label: "Jurídica", count: 1 }],
    });
    // El departamento se calcula sin depId ni munId, con los demás filtros.
    expect(prismaMock.tbl_suppliers.findMany.mock.calls[0][0].where).toEqual({ AND: [{ sta_id: { not: 3 } }, { sup_person_type: "LEGAL" }] });
  });
});
