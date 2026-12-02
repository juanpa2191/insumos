import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/partners/customers/customers.service.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const KEY = "0b6c3f6e-1b7a-4c1e-9f1e-2a3b4c5d6e7f";

const address = (extra = {}) => ({ name: "PRINCIPAL", address: "CRA 43A # 1-50", munId: 5001, ...extra });

const input = (extra = {}) => ({
  idtId: 1,
  documentNumber: "890.900.608",
  personType: "LEGAL",
  businessName: "CLÍNICA DE PRUEBA S.A.S.",
  contactName: "ANA PÉREZ",
  addresses: [address()],
  ...extra,
});

const municipality = { mun_name: "MEDELLÍN", dep_id: 5, tbl_departments: { dep_name: "ANTIOQUIA" } };

const storedAddress = (extra = {}) => ({
  cad_id: 11,
  cus_id: 4,
  cad_name: "PRINCIPAL",
  cad_address: "CRA 43A # 1-50",
  mun_id: 5001,
  cad_phone: null,
  cad_delivery_notes: null,
  cad_is_main: true,
  cad_order: 1,
  tbl_municipalities: municipality,
  ...extra,
});

const stored = (extra = {}) => ({
  cus_id: 4,
  idt_id: 1,
  cus_document_number: "890900608",
  cus_check_digit: "9",
  cus_person_type: "LEGAL",
  cus_business_name: "CLÍNICA DE PRUEBA S.A.S.",
  cus_trade_name: null,
  cus_phone: null,
  cus_email: null,
  cus_contact_name: "ANA PÉREZ",
  cus_contact_phone: null,
  cus_notes: null,
  sta_id: 1,
  tbl_customer_addresses: [storedAddress()],
  ...extra,
});

/** Los municipios pedidos existen. */
const municipalitiesExist = () =>
  prismaMock.tbl_municipalities.findMany.mockImplementation(({ where }) => Promise.resolve(where.mun_id.in.map((id) => ({ mun_id: id }))));

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_sales.findMany.mockResolvedValue([]);
  prismaMock.tbl_sales.count.mockResolvedValue(0);
  municipalitiesExist();
});

const lockedTables = () => prismaMock.$queryRawUnsafe.mock.calls.map((call) => call[0].match(/FROM (\w+)/)[1]);

describe("customers.service.saveCustomer: crear", () => {
  it("crea con el dígito calculado, la dirección principal y la bitácora", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_customers.findFirst.mockResolvedValue(null);
    prismaMock.tbl_customers.create.mockResolvedValue({ cus_id: 4 });
    const result = await service.saveCustomer({ cusId: 0, input: input(), ctx, idempotencyKey: KEY });
    expect(result).toEqual({ message: "Cliente creado.", cusId: 4 });
    expect(prismaMock.tbl_customers.create.mock.calls[0][0].data).toMatchObject({
      cus_document_number: "890900608",
      cus_check_digit: "9",
      cus_person_type: "LEGAL",
      sta_id: 1,
      cus_create_by: 1,
      cus_idempotency_key: KEY,
    });
    expect(prismaMock.tbl_customer_addresses.createMany.mock.calls[0][0].data).toEqual([
      { cus_id: 4, cad_name: "PRINCIPAL", cad_address: "CRA 43A # 1-50", mun_id: 5001, cad_phone: null, cad_delivery_notes: null, cad_is_main: true, cad_order: 1 },
    ]);
    const fields = prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data.map((r) => r.aud_field);
    expect(fields).toEqual(expect.arrayContaining(["cus_document_number", "cus_check_digit", "addresses"]));
  });

  it("documento repetido entre no eliminados: 409 con el mensaje declarado", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_customers.findFirst.mockResolvedValue({ cus_id: 2 });
    await expect(service.saveCustomer({ cusId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 409,
      message: "Ya existe un cliente con ese tipo y número de documento.",
    });
    expect(prismaMock.tbl_customers.findFirst.mock.calls[0][0].where).toMatchObject({ sta_id: { not: 3 } });
  });

  it("un municipio que no existe: 400", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_municipalities.findMany.mockResolvedValue([]);
    await expect(service.saveCustomer({ cusId: 0, input: input(), ctx, idempotencyKey: KEY })).rejects.toMatchObject({
      statusCode: 400,
      message: "El municipio no existe.",
    });
    expect(prismaMock.tbl_customers.create).not.toHaveBeenCalled();
  });

  it("el reintento con la misma clave devuelve el cliente ya creado sin crear otro", async () => {
    // El hash lo calcula idempotency.service: se toma del primer guardado.
    prismaMock.tbl_customers.findUnique.mockResolvedValue(null);
    prismaMock.tbl_customers.findFirst.mockResolvedValue(null);
    prismaMock.tbl_customers.create.mockResolvedValue({ cus_id: 4 });
    await service.saveCustomer({ cusId: 0, input: input(), ctx, idempotencyKey: KEY });
    const { cus_idempotency_hash: hash } = prismaMock.tbl_customers.create.mock.calls[0][0].data;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    jest.clearAllMocks();
    prismaMock.tbl_customers.findUnique.mockResolvedValue({ cus_id: 4, cus_idempotency_hash: hash, cus_create_by: 1 });
    await expect(service.saveCustomer({ cusId: 0, input: input(), ctx, idempotencyKey: KEY })).resolves.toEqual({ message: "Cliente creado.", cusId: 4 });
    expect(prismaMock.tbl_customers.create).not.toHaveBeenCalled();
  });
});

describe("customers.service.saveCustomer: editar", () => {
  it("bloquea el cliente y sincroniza las direcciones por id", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(
      stored({ tbl_customer_addresses: [storedAddress(), storedAddress({ cad_id: 12, cad_name: "SEDE VIEJA", cad_is_main: false, cad_order: 2 })] })
    );
    prismaMock.tbl_customers.findFirst.mockResolvedValue(null);
    const addresses = [address({ cadId: 11, isMain: false }), address({ name: "SEDE NUEVA", munId: 5266, isMain: true })];
    await expect(service.saveCustomer({ cusId: 4, input: input({ addresses }), ctx })).resolves.toEqual({ message: "Cliente actualizado." });
    expect(lockedTables()).toEqual(["tbl_customers"]);
    expect(prismaMock.tbl_customer_addresses.deleteMany.mock.calls[0][0].where).toEqual({ cus_id: 4, cad_id: { in: [12] } });
    expect(prismaMock.tbl_customer_addresses.update.mock.calls[0][0]).toMatchObject({ where: { cad_id: 11 }, data: { cad_is_main: false, cad_order: 1 } });
    expect(prismaMock.tbl_customer_addresses.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ cus_id: 4, cad_name: "SEDE NUEVA", mun_id: 5266, cad_is_main: true, cad_order: 2 }),
    ]);
    const rows = prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data;
    expect(rows.map((r) => r.aud_field)).toEqual(["addresses"]);
  });

  it("una dirección quitada que ya usa una venta se desactiva en vez de borrarse", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(
      stored({ tbl_customer_addresses: [storedAddress(), storedAddress({ cad_id: 12, cad_name: "SEDE VIEJA", cad_is_main: false, cad_order: 2 })] })
    );
    prismaMock.tbl_customers.findFirst.mockResolvedValue(null);
    prismaMock.tbl_sales.findMany.mockResolvedValue([{ cad_id: 12 }]);
    await service.saveCustomer({ cusId: 4, input: input({ addresses: [address({ cadId: 11, isMain: true })] }), ctx });
    expect(prismaMock.tbl_sales.findMany.mock.calls[0][0].where).toEqual({ cad_id: { in: [12] } });
    expect(prismaMock.tbl_customer_addresses.updateMany).toHaveBeenCalledWith({ where: { cus_id: 4, cad_id: { in: [12] } }, data: { cad_active: false, cad_is_main: false } });
    expect(prismaMock.tbl_customer_addresses.deleteMany).not.toHaveBeenCalled();
  });

  it("una dirección de otro cliente: 400", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_customers.findFirst.mockResolvedValue(null);
    const addresses = [address({ cadId: 99 })];
    await expect(service.saveCustomer({ cusId: 4, input: input({ addresses }), ctx })).rejects.toMatchObject({
      statusCode: 400,
      message: "Una de las direcciones no pertenece al cliente.",
    });
    expect(prismaMock.tbl_customers.update).not.toHaveBeenCalled();
  });

  it("guardar sin cambios no escribe la bitácora", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_customers.findFirst.mockResolvedValue(null);
    await service.saveCustomer({ cusId: 4, input: input({ addresses: [address({ cadId: 11, isMain: true })] }), ctx });
    expect(prismaMock.tbl_audit_log.createMany).not.toHaveBeenCalled();
  });

  it("editar un cliente eliminado: 404", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(stored({ sta_id: 3 }));
    await expect(service.saveCustomer({ cusId: 4, input: input(), ctx })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("customers.service: estado y eliminación", () => {
  it("eliminar llena las columnas de eliminación (DEC-006)", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(stored());
    await service.deleteCustomer({ cusId: 4, ctx });
    expect(prismaMock.tbl_customers.update.mock.calls[0][0].data).toMatchObject({ sta_id: 3, cus_delete_by: 1, cus_delete_at: expect.any(Date) });
  });

  it("un cliente con ventas no se elimina: 409", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(stored());
    prismaMock.tbl_sales.count.mockResolvedValue(2);
    await expect(service.deleteCustomer({ cusId: 4, ctx })).rejects.toMatchObject({
      statusCode: 409,
      message: "No se puede eliminar el cliente: tiene ventas registradas. Desactívalo.",
    });
    expect(prismaMock.tbl_customers.update).not.toHaveBeenCalled();
  });

  it("desactivar audita el cambio de estado", async () => {
    prismaMock.tbl_customers.findUnique.mockResolvedValue(stored());
    await expect(service.changeStatusCustomer({ cusId: 4, staId: 2, ctx })).resolves.toEqual({ message: "Cliente desactivado." });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_field: "sta_id", aud_new_value: "2" });
  });
});

describe("customers.service: listado, reporte y selectores", () => {
  it("los filtros van en AND, el municipio y el departamento buscan en cualquier dirección", async () => {
    prismaMock.tbl_customers.findMany.mockResolvedValue([stored()]);
    prismaMock.tbl_customers.count.mockResolvedValue(1);
    prismaMock.tbl_customers.groupBy.mockResolvedValue([]);
    const result = await service.paginationCustomers({ document: "890.900", name: "clínica", depId: 5, munId: 5001, personType: "LEGAL" });
    expect(prismaMock.tbl_customers.findMany.mock.calls[0][0].where).toEqual({
      AND: [
        { sta_id: { not: 3 } },
        { cus_document_number: { contains: "890900" } },
        { OR: [{ cus_business_name: { contains: "clínica" } }, { cus_trade_name: { contains: "clínica" } }] },
        { tbl_customer_addresses: { some: { cad_active: true, tbl_municipalities: { dep_id: 5 } } } },
        { tbl_customer_addresses: { some: { cad_active: true, mun_id: 5001 } } },
        { cus_person_type: "LEGAL" },
      ],
    });
    expect(result.results[0]).toMatchObject({
      cusId: 4,
      documentText: "890.900.608-9",
      documentTypeKey: "NIT",
      personTypeName: "Jurídica",
      mainAddress: { cityText: "MEDELLÍN (ANTIOQUIA)", depId: 5 },
    });
  });

  it("el reporte usa los mismos filtros y responde un xlsx", async () => {
    prismaMock.tbl_customers.count.mockResolvedValue(1);
    prismaMock.tbl_customers.findMany.mockResolvedValue([stored()]);
    const file = await service.exportCustomers({ format: "xlsx", personType: "LEGAL" });
    expect(prismaMock.tbl_customers.findMany.mock.calls[0][0].where).toEqual({ AND: [{ sta_id: { not: 3 } }, { cus_person_type: "LEGAL" }] });
    expect(file.fileName).toMatch(/^clientes_\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(file.buffer.subarray(0, 2).toString()).toBe("PK");
  });

  it("el selector muestra el documento con dígito y la razón social", async () => {
    prismaMock.tbl_customers.findMany.mockResolvedValue([{ cus_id: 4, cus_document_number: "890900608", cus_check_digit: "9", cus_business_name: "CLÍNICA", sta_id: 1 }]);
    await expect(service.getCustomersSelect({})).resolves.toEqual([{ value: 4, label: "890.900.608-9 · CLÍNICA", staId: 1 }]);
  });
});

describe("customers.service.getCustomerFilterOptions (DEC-040)", () => {
  it("los municipios salen de las direcciones de los clientes filtrados, dentro del departamento elegido", async () => {
    const municipality = (mun_id, mun_name, dep_id, dep_name) => ({ mun_name, dep_id, tbl_departments: { dep_name } });
    prismaMock.tbl_customer_addresses.findMany.mockResolvedValue([
      { cus_id: 4, mun_id: 5001, tbl_municipalities: municipality(5001, "MEDELLÍN", 5, "ANTIOQUIA") },
      { cus_id: 4, mun_id: 11001, tbl_municipalities: municipality(11001, "BOGOTÁ, D.C.", 11, "BOGOTÁ, D.C.") },
    ]);
    prismaMock.tbl_customers.groupBy.mockResolvedValue([{ cus_person_type: "LEGAL", _count: { _all: 1 } }]);
    const options = await service.getCustomerFilterOptions({ depId: 5 });
    expect(options.depId.map((o) => o.label)).toEqual(["ANTIOQUIA", "BOGOTÁ, D.C."]);
    expect(options.munId).toEqual([{ value: 5001, label: "MEDELLÍN", count: 1 }]);
    expect(prismaMock.tbl_customer_addresses.findMany.mock.calls[0][0].where).toEqual({ cad_active: true, tbl_customers: { sta_id: { not: 3 } } });
  });
});
