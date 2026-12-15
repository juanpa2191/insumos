import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/app/settings/settings.service.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const row = (value = "6") => ({ set_id: 1, set_key: "EXPIRY_WARNING_MONTHS", set_name: "Meses de aviso antes del vencimiento", set_value: value });

beforeEach(() => jest.clearAllMocks());

describe("settings.service", () => {
  it("guarda un valor válido bloqueando el parámetro y lo audita con el valor anterior", async () => {
    prismaMock.tbl_settings.findUnique.mockResolvedValue(row("6"));
    prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
    await expect(service.saveSetting({ key: "EXPIRY_WARNING_MONTHS", value: " 4 ", ctx })).resolves.toEqual({ message: "Parámetro actualizado." });
    expect(prismaMock.$queryRawUnsafe.mock.calls[0][0]).toMatch(/tbl_settings .*FOR UPDATE/);
    expect(prismaMock.tbl_settings.update.mock.calls[0][0].data).toEqual({ set_value: "4", set_update_by: 1 });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({
      aud_entity: "PARAMETRO",
      aud_record_id: "EXPIRY_WARNING_MONTHS",
      aud_old_value: "6",
      aud_new_value: "4",
    });
  });

  it.each(["0", "37", "6.5", "seis", ""])("rechaza %p con el mensaje del parámetro", async (value) => {
    await expect(service.saveSetting({ key: "EXPIRY_WARNING_MONTHS", value, ctx })).rejects.toMatchObject({
      statusCode: 400,
      message: "Los meses de aviso deben ser un entero entre 1 y 36.",
    });
    expect(prismaMock.tbl_settings.update).not.toHaveBeenCalled();
  });

  it("una fecha se guarda solo si el día existe", async () => {
    const cutoff = { set_id: 20, set_key: "INVOICE_MAIL_CUTOFF_DATE", set_name: "Fecha de corte", set_value: "2027-01-01" };
    prismaMock.tbl_settings.findUnique.mockResolvedValue(cutoff);
    prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
    for (const value of ["2027-02-30", "01/02/2027", "1999-01-01", ""]) {
      await expect(service.saveSetting({ key: "INVOICE_MAIL_CUTOFF_DATE", value, ctx })).rejects.toMatchObject({ statusCode: 400, message: "La fecha de corte no es válida." });
    }
    await service.saveSetting({ key: "INVOICE_MAIL_CUTOFF_DATE", value: "2027-02-28", ctx });
    expect(prismaMock.tbl_settings.update.mock.calls[0][0].data).toEqual({ set_value: "2027-02-28", set_update_by: 1 });
  });

  it("una clave que no está declarada: 404", async () => {
    await expect(service.saveSetting({ key: "OTRA", value: "1", ctx })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("el mismo valor no escribe ni audita", async () => {
    prismaMock.tbl_settings.findUnique.mockResolvedValue(row("6"));
    await service.saveSetting({ key: "EXPIRY_WARNING_MONTHS", value: "6", ctx });
    expect(prismaMock.tbl_settings.update).not.toHaveBeenCalled();
    expect(prismaMock.tbl_audit_log.createMany).not.toHaveBeenCalled();
  });

  it("el listado muestra solo las claves declaradas, con su rango", async () => {
    prismaMock.tbl_settings.findMany.mockResolvedValue([row(), { set_id: 99, set_key: "HUERFANA", set_name: "x", set_value: "1" }]);
    const settings = await service.getSettings();
    expect(settings).toEqual([expect.objectContaining({ key: "EXPIRY_WARNING_MONTHS", value: "6", type: "integer", min: 1, max: 36 })]);
  });

  it("el valor vigente cae al inicial si la fila falta o es inválida", async () => {
    prismaMock.tbl_settings.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ set_value: "99" }).mockResolvedValueOnce({ set_value: "3" });
    await expect(service.getSettingValue("EXPIRY_WARNING_MONTHS")).resolves.toBe("6");
    await expect(service.getSettingValue("EXPIRY_WARNING_MONTHS")).resolves.toBe("6");
    await expect(service.getSettingValue("EXPIRY_WARNING_MONTHS")).resolves.toBe("3");
  });
});
