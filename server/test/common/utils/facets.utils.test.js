import { jest } from "@jest/globals";
import { countBy, facetOptions, locationFacets, withoutFilters } from "../../../src/common/utils/facets.utils.js";

describe("facets.utils", () => {
  it("countBy agrupa por la columna y descarta los nulos", async () => {
    const model = { groupBy: jest.fn().mockResolvedValue([{ pty_id: 2, _count: { _all: 98 } }, { pty_id: null, _count: { _all: 1 } }]) };
    await expect(countBy(model, { a: 1 }, "pty_id")).resolves.toEqual(new Map([[2, 98]]));
    expect(model.groupBy).toHaveBeenCalledWith({ by: ["pty_id"], where: { a: 1 }, _count: { _all: true } });
  });

  it("withoutFilters quita solo las claves pedidas", () => {
    expect(withoutFilters({ ptyId: 2, catId: 1, name: "x" }, ["ptyId"])).toEqual({ catId: 1, name: "x" });
  });

  it("facetOptions ordena por nombre y conserva el elegido sin registros", () => {
    const options = facetOptions(new Map([[2, 98], [1, 140]]), (id) => ({ 1: "Insumo médico", 2: "Medicamento", 3: "Equipo médico" })[id], 3);
    expect(options).toEqual([
      { value: 3, label: "Equipo médico", count: 0 },
      { value: 1, label: "Insumo médico", count: 140 },
      { value: 2, label: "Medicamento", count: 98 },
    ]);
  });

  it("locationFacets cuenta registros distintos y limita los municipios al departamento elegido", () => {
    const rows = [
      { ownerId: 1, munId: 5001, munName: "MEDELLÍN", depId: 5, depName: "ANTIOQUIA" },
      { ownerId: 1, munId: 5266, munName: "ENVIGADO", depId: 5, depName: "ANTIOQUIA" },
      { ownerId: 1, munId: 11001, munName: "BOGOTÁ, D.C.", depId: 11, depName: "BOGOTÁ, D.C." },
      { ownerId: 2, munId: 11001, munName: "BOGOTÁ, D.C.", depId: 11, depName: "BOGOTÁ, D.C." },
    ];
    const facets = locationFacets({ departmentRows: rows, municipalityRows: rows, depId: 5 });
    expect(facets.depId).toEqual([
      { value: 5, label: "ANTIOQUIA", count: 1 },
      { value: 11, label: "BOGOTÁ, D.C.", count: 2 },
    ]);
    expect(facets.munId).toEqual([
      { value: 5266, label: "ENVIGADO", count: 1 },
      { value: 5001, label: "MEDELLÍN", count: 1 },
    ]);
  });
});
