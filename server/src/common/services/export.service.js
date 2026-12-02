// Reportes de listados en Excel y PDF (DEC-027, patrón LIST_EXPORT). Este servicio solo lee con el
// tope y presenta: no arma filtros ni calcula. El módulo le pasa las filas ya convertidas a DTO, las
// columnas y la descripción de los filtros aplicados. Opcionalmente, una tabla de detalle (`details`):
// las líneas de cada registro, una por fila (en Excel, una segunda hoja; en PDF, una sección aparte).
//
// Pendiente (debt/TECHNICAL_DEBT.md): logo y datos de la organización en el encabezado y el pie,
// cuando existan los parámetros de la empresa (billing/).
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { httpError } from "../utils/httpError.utils.js";

export const EXPORT_MAX_ROWS = 5000;
export const EXPORT_FORMATS = Object.freeze(["xlsx", "pdf"]);

const CONTENT_TYPES = Object.freeze({
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
});

/**
 * Lee las filas del reporte: cuenta antes de leer y nunca corta en silencio.
 * Vacío → 422 (salvo allowEmpty); más de EXPORT_MAX_ROWS → 422 pidiendo afinar filtros.
 */
export const findExportRows = async (model, { where, select, orderBy }, { allowEmpty = false } = {}) => {
  const total = await model.count({ where });
  if (total === 0 && !allowEmpty) throw httpError(422, "No hay registros para exportar con estos filtros.");
  if (total > EXPORT_MAX_ROWS) {
    throw httpError(422, `El reporte tendría ${total.toLocaleString("es-CO")} filas y el máximo es ${EXPORT_MAX_ROWS.toLocaleString("es-CO")}. Afina los filtros.`);
  }
  return model.findMany({ where, select, orderBy });
};

const filterText = (filter) => `${filter.label}: ${filter.value}`;

const filtersText = (filters) => (filters.length ? `Filtros: ${filters.map(filterText).join(" · ")}` : "Sin filtros");

const rowsText = (count) => `${count.toLocaleString("es-CO")} ${count === 1 ? "registro" : "registros"}`;

const RIGHT_ALIGNED = new Set(["money", "percent", "number"]);

const generatedAt = (date) =>
  new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeStyle: "short" }).format(date);

/** Texto de una celda según su tipo, para el PDF (los importes, con separador de miles). */
const cellText = (column, value) => {
  if (value === null || value === undefined || value === "") return "";
  if (column.type === "boolean") return value ? "Sí" : "No";
  if (column.type === "money") return `$${formatMoneyText(String(value))}`;
  if (column.type === "percent") return `${trimZeros(String(value))} %`;
  return String(value);
};

/** "19.00" → "19", "12.50" → "12.5", sobre el texto. */
const trimZeros = (text) => {
  if (!text.includes(".")) return text;
  let end = text.length;
  while (text[end - 1] === "0") end -= 1;
  if (text[end - 1] === ".") end -= 1;
  return text.slice(0, end);
};

/** "14500.00" → "14.500,00", sobre el texto (DEC-024: sin pasar por número). */
export const formatMoneyText = (text) => {
  const [integer, decimals = "00"] = text.split(".");
  const negative = integer.startsWith("-");
  const digits = negative ? integer.slice(1) : integer;
  const groups = [];
  for (let end = digits.length; end > 0; end -= 3) groups.unshift(digits.slice(Math.max(end - 3, 0), end));
  const grouped = groups.join(".");
  return `${negative ? "-" : ""}${grouped},${decimals.padEnd(2, "0")}`;
};

const fileName = (title, format, date) => {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .toLowerCase();
  return `${slug}_${date.toISOString().slice(0, 10)}.${format}`;
};

/** Una hoja con título, fecha, conteo, filtros y la tabla con encabezado fijo y autofiltro. */
const addSheet = (workbook, { title, columns, rows, filters, date }) => {
  const sheet = workbook.addWorksheet(title.slice(0, 31), { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1 } });

  sheet.addRow([title]).font = { bold: true, size: 14 };
  sheet.addRow([`Generado el ${generatedAt(date)}`]);
  sheet.addRow([rowsText(rows.length)]);
  sheet.addRow([filtersText(filters)]);
  sheet.addRow([]);

  const header = sheet.addRow(columns.map((c) => c.header));
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E7D6B" } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  const headerRow = header.number;

  for (const row of rows) {
    const values = columns.map((column) => {
      const value = row[column.key];
      if (value === null || value === undefined) return null;
      if (column.type === "boolean") return value ? "Sí" : "No";
      // Excel guarda el número como doble: el importe ya viene redondeado como texto y solo se presenta (DEC-027).
      if (column.type === "money" || column.type === "percent") return Number(value);
      return value;
    });
    sheet.addRow(values);
  }

  columns.forEach((column, index) => {
    const col = sheet.getColumn(index + 1);
    col.width = column.width ?? 16;
    if (column.type === "money") col.numFmt = "#,##0.00";
    if (column.type === "percent") col.numFmt = 'General" %"';
    if (column.wrap) col.alignment = { wrapText: true, vertical: "top" };
  });
  sheet.views = [{ state: "frozen", ySplit: headerRow }];
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: columns.length } };
};

const renderXlsx = async ({ title, columns, rows, filters, date, details }) => {
  const workbook = new ExcelJS.Workbook();
  workbook.created = date;
  addSheet(workbook, { title, columns, rows, filters, date });
  if (details) addSheet(workbook, { ...details, filters, date });
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

const renderPdf = ({ title, columns, rows, filters, date, details }) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30, bufferPages: true });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = doc.page.margins.left;
    const usable = doc.page.width - left - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom - 20;

    /** Encabezado del reporte o de una sección: título, fecha, conteo y filtros. */
    const drawTitle = (text, count) => {
      doc.font("Helvetica-Bold").fontSize(14).fillColor("#000000").text(text, left);
      doc.font("Helvetica").fontSize(8).fillColor("#555555");
      doc.text(`Generado el ${generatedAt(date)} · ${rowsText(count)}`);
      doc.text(filtersText(filters));
      doc.moveDown(0.5).fillColor("#000000");
    };

    /** Tabla con su encabezado, que se repite en cada página. */
    const drawTable = (columns, rows) => {
      const totalWeight = columns.reduce((sum, c) => sum + (c.width ?? 16), 0);
      const widths = columns.map((c) => (usable * (c.width ?? 16)) / totalWeight);

      const drawHeader = () => {
        doc.font("Helvetica-Bold").fontSize(7).fillColor("#FFFFFF");
        const height = Math.max(...columns.map((c, i) => doc.heightOfString(c.header, { width: widths[i] - 4 }))) + 6;
        doc.rect(left, doc.y, usable, height).fill("#2E7D6B");
        let x = left;
        const top = doc.y;
        columns.forEach((c, i) => {
          doc.fillColor("#FFFFFF").text(c.header, x + 2, top + 3, { width: widths[i] - 4 });
          x += widths[i];
        });
        doc.y = top + height;
        doc.font("Helvetica").fillColor("#000000");
      };

      drawHeader();

      rows.forEach((row, rowIndex) => {
        doc.fontSize(7);
        const texts = columns.map((c) => cellText(c, row[c.key]));
        const height = Math.max(...texts.map((t, i) => doc.heightOfString(t || " ", { width: widths[i] - 4 }))) + 4;
        if (doc.y + height > bottom()) {
          doc.addPage();
          drawHeader();
          doc.fontSize(7);
        }
        const top = doc.y;
        if (rowIndex % 2 === 1) doc.rect(left, top, usable, height).fill("#F2F6F5").fillColor("#000000");
        let x = left;
        texts.forEach((text, i) => {
          doc.text(text, x + 2, top + 2, { width: widths[i] - 4, align: RIGHT_ALIGNED.has(columns[i].type) ? "right" : "left" });
          x += widths[i];
        });
        doc.y = top + height;
      });
    };

    drawTitle(title, rows.length);
    drawTable(columns, rows);
    if (details) {
      doc.addPage();
      drawTitle(details.title, details.rows.length);
      drawTable(details.columns, details.rows);
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      const y = doc.page.height - doc.page.margins.bottom - 10;
      doc.fontSize(7).fillColor("#777777").text(`${title} · Página ${i + 1} de ${range.count}`, left, y, { width: usable, align: "right", lineBreak: false });
    }
    doc.end();
  });

/**
 * Presenta el reporte.
 * @param {object} args
 * @param {"xlsx"|"pdf"} args.format
 * @param {string} args.title
 * @param {{ header: string, key: string, width?: number, type?: "text"|"number"|"money"|"percent"|"boolean", wrap?: boolean }[]} args.columns
 * @param {object[]} args.rows      DTOs; los importes como texto con 2 decimales (moneyText).
 * @param {{ label: string, value: string }[]} [args.filters]  Filtros aplicados, en palabras.
 * @param {{ title: string, columns: object[], rows: object[] }} [args.details]  Tabla de detalle (las
 *   líneas de cada registro): segunda hoja en Excel, sección aparte en PDF. Las columnas, como `columns`.
 * @returns {Promise<{ buffer: Buffer, contentType: string, fileName: string }>}
 */
export const renderExport = async ({ format, title, columns, rows, filters = [], date = new Date(), details }) => {
  if (!EXPORT_FORMATS.includes(format)) throw httpError(400, "Formato de reporte inválido.");
  const input = { title, columns, rows, filters, date, details };
  const buffer = format === "xlsx" ? await renderXlsx(input) : await renderPdf(input);
  return { buffer, contentType: CONTENT_TYPES[format], fileName: fileName(title, format, date) };
};

/** Envía el archivo con su nombre (Content-Disposition) para que el navegador lo descargue. */
export const sendExport = (res, { buffer, contentType, fileName: name }) => {
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  return res.status(200).send(buffer);
};
