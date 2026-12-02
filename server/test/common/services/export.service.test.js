import { jest } from "@jest/globals";
import ExcelJS from "exceljs";
import { EXPORT_MAX_ROWS, findExportRows, formatMoneyText, renderExport } from "../../../src/common/services/export.service.js";

const model = (count) => ({ count: jest.fn().mockResolvedValue(count), findMany: jest.fn().mockResolvedValue([]) });
const columns = [
  { header: "Código", key: "code" },
  { header: "Precio", key: "price", type: "money" },
  { header: "Estéril", key: "sterile", type: "boolean" },
];
const rows = [{ code: "2-A", price: "14500.00", sterile: true }];

describe("export.service (DEC-027)", () => {
  it("sin filas: 422 sin leer ni generar", async () => {
    const m = model(0);
    await expect(findExportRows(m, { where: {} })).rejects.toMatchObject({ statusCode: 422 });
    expect(m.findMany).not.toHaveBeenCalled();
  });

  it("vacío permitido para un reporte de un registro", async () => {
    await expect(findExportRows(model(0), { where: {} }, { allowEmpty: true })).resolves.toEqual([]);
  });

  it("más filas que el tope: 422 pidiendo afinar filtros, nunca corta en silencio", async () => {
    const m = model(EXPORT_MAX_ROWS + 1);
    await expect(findExportRows(m, { where: {} })).rejects.toMatchObject({ statusCode: 422, message: expect.stringContaining("Afina los filtros") });
    expect(m.findMany).not.toHaveBeenCalled();
  });

  it("genera un xlsx", async () => {
    const file = await renderExport({ format: "xlsx", title: "Productos", columns, rows, date: new Date("2026-12-01T12:00:00Z") });
    expect(file.contentType).toMatch(/spreadsheetml/);
    expect(file.fileName).toBe("productos_2026-12-01.xlsx");
    expect(file.buffer.subarray(0, 2).toString()).toBe("PK");
  });

  it("genera un pdf", async () => {
    const file = await renderExport({ format: "pdf", title: "Productos", columns, rows, filters: [{ label: "Tipo", value: "Medicamento" }] });
    expect(file.contentType).toBe("application/pdf");
    expect(file.buffer.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("formato desconocido: 400", async () => {
    await expect(renderExport({ format: "csv", title: "X", columns, rows })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("formatea importes sobre el texto, sin pasar por número", () => {
    expect(formatMoneyText("14500.00")).toBe("14.500,00");
    expect(formatMoneyText("1234567.5")).toBe("1.234.567,50");
    expect(formatMoneyText("0.00")).toBe("0,00");
  });
  describe("con detalle (las líneas de cada registro)", () => {
    const details = {
      title: "Detalle de compras",
      columns: [
        { header: "Número", key: "number" },
        { header: "Cantidad", key: "quantity", type: "number" },
        { header: "IVA %", key: "vatRate", type: "percent" },
        { header: "Total", key: "total", type: "money" },
      ],
      rows: [
        { number: "C-000001", quantity: 2, vatRate: "19.00", total: "119.00" },
        { number: "C-000001", quantity: 1, vatRate: "0.00", total: "50.00" },
      ],
    };

    it("xlsx: una segunda hoja con su encabezado y una fila por línea", async () => {
      const file = await renderExport({ format: "xlsx", title: "Compras", columns, rows, details });
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.buffer);
      expect(workbook.worksheets.map((w) => w.name)).toEqual(["Compras", "Detalle de compras"]);
      const sheet = workbook.worksheets[1];
      const header = sheet.getRow(6).values.slice(1);
      expect(header).toEqual(["Número", "Cantidad", "IVA %", "Total"]);
      expect(sheet.getRow(7).values.slice(1)).toEqual(["C-000001", 2, 19, 119]);
      expect(sheet.rowCount).toBe(8);
    });

    it("pdf: genera el documento con la sección de detalle", async () => {
      const plain = await renderExport({ format: "pdf", title: "Compras", columns, rows });
      const file = await renderExport({ format: "pdf", title: "Compras", columns, rows, details });
      expect(file.buffer.subarray(0, 4).toString()).toBe("%PDF");
      expect(file.buffer.length).toBeGreaterThan(plain.buffer.length);
    });

    it("sin detalle, el xlsx sigue con una sola hoja", async () => {
      const file = await renderExport({ format: "xlsx", title: "Compras", columns, rows });
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.buffer);
      expect(workbook.worksheets).toHaveLength(1);
    });
  });
});
