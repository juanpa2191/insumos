import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const service = await import("../../../../src/modules/partners/references/references.service.js");

beforeEach(() => jest.clearAllMocks());

describe("references.service", () => {
  it("los tipos de documento salen con sus indicadores", () => {
    const types = service.getDocumentTypes();
    expect(types).toHaveLength(4);
    expect(types.find((t) => t.key === "NIT")).toMatchObject({ usesCheckDigit: true, allowsLegalPerson: true });
  });

  it("los municipios salen del departamento pedido", async () => {
    prismaMock.tbl_municipalities.findMany.mockResolvedValue([{ mun_id: 5001, mun_name: "MEDELLÍN" }]);
    await expect(service.getMunicipalities({ depId: 5 })).resolves.toEqual([{ value: 5001, label: "MEDELLÍN" }]);
    expect(prismaMock.tbl_municipalities.findMany.mock.calls[0][0].where).toEqual({ dep_id: 5 });
  });

  it("un municipio que no existe: 400; repetidos cuentan una vez", async () => {
    prismaMock.tbl_municipalities.findMany.mockResolvedValue([{ mun_id: 5001 }]);
    await expect(service.assertMunicipalitiesExist(prismaMock, [5001, 5001])).resolves.toBeUndefined();
    await expect(service.assertMunicipalitiesExist(prismaMock, [5001, 99999])).rejects.toMatchObject({ statusCode: 400, message: "El municipio no existe." });
  });
});
