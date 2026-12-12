// Encabezado de la factura y reconocimiento del producto (DESGLOSE_LECTURA_FOTO, tarea 4): funciones puras.
import { findInvoiceNumber, findPrintedDate, findSupplierId, formatInvoiceNumber } from "../../../../../src/modules/purchasing/purchases/invoiceReader/invoiceHeader.js";
import { aliasKey, bestByName, closestLearned, lotKey, similarity } from "../../../../../src/modules/purchasing/purchases/invoiceReader/productMatch.js";

const suppliers = [
  { supId: 1, documentNumber: "900304556", checkDigit: "3" },
  { supId: 2, documentNumber: "811000620", checkDigit: "9" },
];

describe("invoiceHeader", () => {
  it("encuentra al proveedor por su NIT, con o sin puntos y dígito; el de más arriba", () => {
    expect(findSupplierId(["DISTRIBUIDORA", "Nit: 900304556-3"], suppliers)).toBe(1);
    expect(findSupplierId(["NIT:811.000.620-9", "Nit: 900304556-3"], suppliers)).toBe(2);
    expect(findSupplierId(["NIT 8110006209"], suppliers)).toBe(2);
    // El NIT del cliente (nosotros) no es un proveedor.
    expect(findSupplierId(["Nit: 85469217-4"], suppliers)).toBeNull();
  });

  it("da forma al número: prefijo, guion y cifras", () => {
    expect(formatInvoiceNumber("FIE 35068")).toBe("FIE-35068");
    expect(formatInvoiceNumber("FERI1902835")).toBe("FERI-1902835");
    expect(formatInvoiceNumber("97751")).toBe("97751");
    expect(formatInvoiceNumber("ABC")).toBeNull();
  });

  it("busca primero el prefijo que el proveedor ya usó y descarta rangos y cuentas", () => {
    const lines = ["RESOLUCION DIAN No. 18764 AUTORIZA DEL FRE 63001 AL", "FRE 83000 FECHA VIGENCIA DESDE", "Ahorros Bancolombia N° 34253910561", "FACTURA No. FRE 72397"];
    expect(findInvoiceNumber(lines, ["FRE-71000"])).toBe("FRE-72397");
    expect(findInvoiceNumber(["FACTURA ELECTRÓNICA DE VENTA No: FERI1902835 Número de resolución DIAN 1876"])).toBe("FERI-1902835");
    expect(findInvoiceNumber(["Factura No. 746090"], ["90168"])).toBe("746090");
    expect(findInvoiceNumber(["Sin número"])).toBeNull();
  });

  it("la fecha impresa, solo como referencia (no la de vencimiento)", () => {
    expect(findPrintedDate(["Fecha Vencimiento: 12/12/2026", "Fecha Expedición: 2026-11-12"])).toBe("2026-11-12");
    expect(findPrintedDate(["Sin fecha"])).toBeNull();
  });
});

describe("productMatch", () => {
  it("la clave de la memoria: código del proveedor o descripción normalizada", () => {
    expect(aliasKey("Gasa estéril  10x10")).toBe("D:GASA ESTERIL 10X10");
    expect(aliasKey("")).toBeNull();
  });

  it("el lote se compara sin guiones, espacios, barras ni puntos", () => {
    expect(lotKey("HD-260 625")).toBe(lotKey("HD260625"));
    expect(lotKey("a/b.c")).toBe("ABC");
  });

  it("sugiere el producto de nombre más parecido, desde 0,5", () => {
    const products = [
      { prdId: 1, code: "30-A", name: "GASA TEJIDA NO ESTERIL 10 CTS. X 10 CTS. PAQUETE X 200 UNIDADES" },
      { prdId: 2, code: "35-G", name: "GUANTES DE NITRILO SIN POLVO COLOR AZUL TALLA S" },
    ];
    expect(similarity("GUANTE NITRILO TALLA S", products[1].name)).toBeGreaterThan(0.5);
    expect(bestByName("GUANTE NITRILO TALLA S AZUL", products)).toMatchObject({ prdId: 2 });
    expect(bestByName("TERMOMETRO DIGITAL", products)).toBeNull();
  });
});

describe("productMatch: lo aprendido con una descripción casi igual", () => {
  const learned = [
    { spa_description: "ROLLO GASA 100 YDS I40 CPTO EC MS", prd_id: 52 },
    { spa_description: "MASCARILLAS FACIALES CJX50", prd_id: 45 },
  ];

  it("una letra cambiada por el lector propone lo aprendido", () => {
    expect(closestLearned("ROLLO GASA 100 YDS 140 CPTO EC MS", learned)).toMatchObject({ alias: { prd_id: 52 } });
  });

  it("una descripción distinta no", () => {
    expect(closestLearned("GUANTE NITRILO TALLA M", learned)).toBeNull();
    expect(closestLearned("MASCARILLAS", learned)).toBeNull();
  });
});
