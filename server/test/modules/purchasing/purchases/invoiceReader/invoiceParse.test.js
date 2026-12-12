// Armado de renglones de la factura (DESGLOSE_LECTURA_FOTO, tarea 3) con cajas armadas a mano: sin
// fotos ni datos de clientes. Cada caja imita lo que devuelve el lector: centro, ancho, alto, ángulo 0,
// texto y la posición relativa de cada carácter.
import { parseDate, parseInvoice, readNumber } from "../../../../../src/modules/purchasing/purchases/invoiceReader/invoiceParse.js";

const H = 20;
const box = (text, x, y, charWidth = 10) => {
  const w = text.length * charWidth;
  return { cx: x + w / 2, cy: y, w, h: H, t: 0, text, score: 0.95, ch: [...text].map((c, i) => [c, (i + 0.5) / text.length]) };
};

const header = (y = 100) => [box("CANT", 50, y), box("DESCRIPCION", 120, y), box("LOTE", 300, y), box("VENCE", 380, y), box("VALOR UNITARIO", 480, y), box("TOTAL", 660, y)];

const row = (y, { qty, desc, lot, exp, unit, total }) =>
  [
    qty && box(qty, 60, y, 8),
    desc && box(desc, 120, y, 8),
    lot && box(lot, 300, y, 8),
    exp && box(exp, 380, y, 8),
    unit && box(unit, 520, y, 8),
    total && box(total, 660, y, 8),
  ].filter(Boolean);

const invoice = (footer) => ({
  w: 800,
  h: 600,
  boxes: [
    box("DISTRIBUIDORA DE PRUEBA SAS", 50, 30),
    ...header(),
    ...row(140, { qty: "2", desc: "GASA ESTERIL 10X10", lot: "AB123", exp: "31/05/2027", unit: "5.000", total: "10.000" }),
    ...row(180, { qty: "3", desc: "JERINGA 5ML", lot: "CD-45", exp: "MAY 2028", unit: "1.000", total: "4.500" }),
    ...row(220, { desc: "GUANTES NITRILO", lot: "EF6", exp: "2029-01-15", unit: "2.000", total: "6.000" }),
    box("SUBTOTAL", 480, 270),
    box(footer, 660, 270),
  ],
});

describe("invoiceParse: renglones de la tabla", () => {
  it("reconoce la tabla, lee cada renglón y marca el que no cuadra", () => {
    const result = parseInvoice(invoice("99.999"));
    expect(result.found).toBe(true);
    expect(result.rows).toHaveLength(3);
    const [a, b, c] = result.rows;
    expect(a).toMatchObject({ qty: 2, unit: 5000, total: 10000, lot: "AB123", exp: "2027-05-31", flag: "ok" });
    expect(a.desc).toBe("GASA ESTERIL 10X10");
    // 3 × 1.000 ≠ 4.500 y 4,5 no es entero: no cuadra.
    expect(b).toMatchObject({ qty: 3, unit: 1000, total: 4500, lot: "CD-45", exp: "2028-05-31", flag: "alerta" });
    // Sin cantidad: 6.000 / 2.000 = 3, deducida.
    expect(c).toMatchObject({ qty: 3, unit: 2000, total: 6000, exp: "2029-01-15", flag: "deducido" });
    expect(result.sum).toBe(false);
    // La cantidad que faltó se vuelve a leer en la foto.
    expect(result.need).toHaveLength(1);
  });

  it("si la suma cuadra con un total del pie, los renglones dudosos quedan comprobados", () => {
    // 2 × 5.000 + 3 × 1.000 + 3 × 2.000 = 19.000
    const result = parseInvoice(invoice("19.000"));
    expect(result.sum).toBe(true);
    expect(result.rows.map((r) => r.flag)).toEqual(["ok", "ok por total", "ok por total"]);
  });

  it("una cantidad vuelta a leer reemplaza la vacía", () => {
    const first = parseInvoice(invoice("99.999"));
    const fixed = parseInvoice(invoice("99.999"), { [first.need[0].y]: "3" });
    expect(fixed.rows[2]).toMatchObject({ qty: 3, flag: "ok" });
  });

  it("sin fila de títulos no hay renglones; con las columnas de la página anterior, sí", () => {
    const page2 = { w: 800, h: 600, boxes: [...row(140, { qty: "2", desc: "GASA ESTERIL 10X10", lot: "AB123", exp: "31/05/2027", unit: "5.000", total: "10.000" })] };
    expect(parseInvoice(page2)).toMatchObject({ found: false, rows: [] });
    const columns = parseInvoice(invoice("99.999")).columns;
    expect(parseInvoice(page2, {}, columns).rows[0]).toMatchObject({ qty: 2, unit: 5000, total: 10000 });
  });

  it("devuelve las líneas de texto (para leer el encabezado)", () => {
    expect(parseInvoice(invoice("99.999")).lines[0]).toBe("DISTRIBUIDORA DE PRUEBA SAS");
  });
});

describe("invoiceParse: números y fechas", () => {
  it("lee importes con punto o coma de miles y corrige O e I", () => {
    expect(readNumber("1.234")).toBe(1234);
    expect(readNumber("1.234,50")).toBe(1234.5);
    expect(readNumber("71,87")).toBe(71.87);
    expect(readNumber("1O.OOO")).toBe(10000);
    expect(readNumber("I2")).toBe(12);
    expect(readNumber("ABC")).toBeNull();
  });

  it("lee las fechas en los formatos vistos; sin día, el último del mes", () => {
    expect(parseDate("2027-05-31")).toBe("2027-05-31");
    expect(parseDate("31/05/2027")).toBe("2027-05-31");
    expect(parseDate("20270531")).toBe("2027-05-31");
    expect(parseDate("30 may. 2030")).toBe("2030-05-30");
    expect(parseDate("FEB 2028")).toBe("2028-02-29");
    expect(parseDate("05/2027")).toBe("2027-05-31");
    expect(parseDate("31/02/2027")).toBeNull();
    expect(parseDate("01/01/1999")).toBeNull();
  });
});
