import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const images = await import("../../../../src/modules/app/settings/companyImages.js");
const settings = await import("../../../../src/modules/app/settings/settings.service.js");

const ctx = { useId: 1, ip: "::1", operationId: "op" };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const dataUrl = (buffer, mime = "image/png") => `data:${mime};base64,${buffer.toString("base64")}`;

beforeEach(() => jest.clearAllMocks());

describe("companyImages", () => {
  it("guarda un PNG con su tipo real y lo audita", async () => {
    prismaMock.tbl_company_images.findUnique.mockResolvedValue(null);
    await expect(images.saveCompanyImage({ key: "LOGO", dataUrl: dataUrl(PNG), ctx })).resolves.toEqual({ message: "Imagen guardada." });
    const call = prismaMock.tbl_company_images.upsert.mock.calls[0][0];
    expect(call.create).toMatchObject({ cim_key: "LOGO", cim_mime: "image/png", cim_size: PNG.length, cim_update_by: 1 });
    expect(prismaMock.tbl_audit_log.createMany.mock.calls[0][0].data[0]).toMatchObject({ aud_entity: "IMAGEN_EMPRESA", aud_operation: "CREAR" });
  });

  it("el tipo sale de los bytes, no del data URL: un JPG declarado como PNG se guarda como JPG", async () => {
    prismaMock.tbl_company_images.findUnique.mockResolvedValue({ cim_size: 10 });
    await images.saveCompanyImage({ key: "PAYMENT_QR", dataUrl: dataUrl(JPEG, "image/png"), ctx });
    expect(prismaMock.tbl_company_images.upsert.mock.calls[0][0].update).toMatchObject({ cim_mime: "image/jpeg" });
  });

  it("rechaza lo que no es PNG ni JPG, y lo que pasa de 500 KB", async () => {
    await expect(images.saveCompanyImage({ key: "LOGO", dataUrl: dataUrl(Buffer.from("GIF89a")), ctx })).rejects.toMatchObject({ statusCode: 400, message: "La imagen debe ser PNG o JPG." });
    const big = Buffer.concat([PNG, Buffer.alloc(images.MAX_IMAGE_BYTES)]);
    await expect(images.saveCompanyImage({ key: "LOGO", dataUrl: dataUrl(big), ctx })).rejects.toMatchObject({ statusCode: 400, message: "La imagen debe pesar máximo 500 KB." });
    expect(prismaMock.tbl_company_images.upsert).not.toHaveBeenCalled();
  });

  it("una clave que no existe: 404; quitar una que no está: 404", async () => {
    await expect(images.saveCompanyImage({ key: "OTRA", dataUrl: dataUrl(PNG), ctx })).rejects.toMatchObject({ statusCode: 404 });
    prismaMock.tbl_company_images.findUnique.mockResolvedValue(null);
    await expect(images.deleteCompanyImage({ key: "LOGO", ctx })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("lista las tres, cargadas o no", async () => {
    prismaMock.tbl_company_images.findMany.mockResolvedValue([{ cim_key: "SIGNATURE", cim_mime: "image/png", cim_size: 12, cim_update_at: null, tbl_users: null }]);
    const list = await images.listCompanyImages();
    expect(list.map((i) => [i.key, i.loaded])).toEqual([
      ["LOGO", false],
      ["SIGNATURE", true],
      ["PAYMENT_QR", false],
    ]);
  });
});

describe("parámetros de texto", () => {
  it("guarda un texto recortado y rechaza el obligatorio vacío o el que pasa del largo", async () => {
    prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_id: 2, set_key: "COMPANY_ISSUER_NAME", set_value: "A" });
    await expect(settings.saveSetting({ key: "COMPANY_ISSUER_NAME", value: "  NUEVO  ", ctx })).resolves.toEqual({ message: "Parámetro actualizado." });
    expect(prismaMock.tbl_settings.update.mock.calls[0][0].data).toEqual({ set_value: "NUEVO", set_update_by: 1 });
    await expect(settings.saveSetting({ key: "COMPANY_ISSUER_NAME", value: "", ctx })).rejects.toMatchObject({ statusCode: 400 });
    await expect(settings.saveSetting({ key: "COMPANY_NIT", value: "x".repeat(31), ctx })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("un texto opcional puede quedar vacío", async () => {
    prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_id: 12, set_key: "COMPANY_EMAIL", set_value: "a@b.co" });
    await expect(settings.saveSetting({ key: "COMPANY_EMAIL", value: "", ctx })).resolves.toEqual({ message: "Parámetro actualizado." });
  });
});
