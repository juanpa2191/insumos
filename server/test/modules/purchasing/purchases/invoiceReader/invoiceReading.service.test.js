// Servicio de lectura de la factura (DESGLOSE_LECTURA_FOTO, tarea 4): el lector de la foto se reemplaza
// por renglones ya armados; se prueba el reconocimiento, las unidades, los lotes y los avisos.
import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const readInvoicePhoto = jest.fn();
jest.unstable_mockModule("../../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../../../src/modules/purchasing/purchases/invoiceReader/ocrRunner.js", () => ({ readInvoicePhoto, OCR_MESSAGES: {} }));
const service = await import("../../../../../src/modules/purchasing/purchases/invoiceReader/invoiceReading.service.js");
const { PRODUCT_TYPES } = await import("../../../../../src/common/constants/productTypes.constants.js");

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const product = (id, name, extra = {}) => ({
  prd_id: id,
  prd_code: `P${id}`,
  prd_name: name,
  sta_id: 1,
  pty_id: PRODUCT_TYPES.MEDICAL_SUPPLY.id,
  prd_tracks_lot: true,
  prd_tracks_expiry: true,
  prd_sale_price: null,
  prd_profit_percent: null,
  bra_id: null,
  lab_id: null,
  prd_sanitary_registration: null,
  tbl_brands: null,
  tbl_laboratories: null,
  ...extra,
});
const row = (extra = {}) => ({ qty: 2, unit: 5000, total: 10000, disc: 0, iva: 19, lot: "HD260625", exp: "2027-05-31", desc: "GASA ESTERIL", code: "", flag: "ok", text: "2 GASA ESTERIL", ...extra });
const parsed = (rows, extra = {}) => ({ rows, columns: [], sum: true, items: null, found: true, lines: ["Nit: 900304556-3", "FACTURA No. FRE 72397"], rotation: 0, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_suppliers.findMany.mockResolvedValue([{ sup_id: 3, sup_document_number: "900304556", sup_check_digit: "3", sup_business_name: "MEDICAL" }]);
  prismaMock.tbl_purchases.findMany.mockResolvedValue([{ pur_invoice_number: "FRE-71000" }]);
  prismaMock.tbl_products.findMany.mockResolvedValue([product(7, "GASA TEJIDA ESTERIL 10 X 10"), product(8, "AGUJA HIPODERMICA 21G CAJA X 100")]);
  prismaMock.tbl_supplier_product_aliases.findMany.mockResolvedValue([]);
  prismaMock.tbl_product_barcodes.findMany.mockResolvedValue([]);
  prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([]);
  prismaMock.tbl_inventory_movements.groupBy.mockResolvedValue([]);
});

describe("invoiceReading.service", () => {
  it("rechaza lo que no es JPG ni PNG, sin llamar al lector", async () => {
    await expect(service.readInvoice({ buffer: Buffer.from("hola"), useId: 1 })).rejects.toMatchObject({ statusCode: 400, message: "La foto debe ser JPG o PNG." });
    await expect(service.readInvoice({ buffer: Buffer.alloc(0), useId: 1 })).rejects.toMatchObject({ statusCode: 400 });
    expect(readInvoicePhoto).not.toHaveBeenCalled();
  });

  it("encabezado: proveedor por el NIT y número con su prefijo", async () => {
    readInvoicePhoto.mockResolvedValue(parsed([row()]));
    const result = await service.readInvoice({ buffer: JPEG, useId: 1 });
    expect(result).toMatchObject({ supId: 3, supplierName: "MEDICAL", invoiceNumber: "FRE-72397", warnings: [] });
  });

  it("sin memoria, el nombre parecido queda como sugerencia con los datos de la factura", async () => {
    readInvoicePhoto.mockResolvedValue(parsed([row()]));
    const [line] = (await service.readInvoice({ buffer: JPEG, useId: 1 })).rows;
    expect(line).toMatchObject({ mark: "SUGGESTED", quantity: 2, unitCost: "5000.00", vatRate: "19.00", discountPercent: "0.00", lotNumber: "HD260625", expiryDate: "2027-05-31" });
    expect(line.product).toMatchObject({ value: 7, code: "P7" });
    expect(line.source).toEqual({ key: "D:GASA ESTERIL", description: "GASA ESTERIL", invoiceUnits: 1, productUnits: 1 });
  });

  it("con la memoria del proveedor: reconocido, con las unidades convertidas", async () => {
    prismaMock.tbl_supplier_product_aliases.findMany.mockResolvedValue([{ spa_key: "D:AGUJA 21G", spa_description: "AGUJA 21G", prd_id: 8, spa_invoice_units: 100, spa_product_units: 1 }]);
    readInvoicePhoto.mockResolvedValue(parsed([row({ code: "AG21", desc: "AGUJA 21G", qty: 300, unit: 71.87, total: 21561, lot: "", exp: null })]));
    const result = await service.readInvoice({ buffer: JPEG, useId: 1 });
    expect(result.rows[0]).toMatchObject({ mark: "RECOGNIZED", quantity: 3, unitCost: "7187.00", invoice: { quantity: 300, unitCost: "71.87" } });
    expect(result.summary).toEqual({ rows: 1, recognized: 1, suggested: 0, none: 0 });
  });

  it("una equivalencia que no da entera deja la cantidad de la factura y avisa", async () => {
    prismaMock.tbl_supplier_product_aliases.findMany.mockResolvedValue([{ spa_key: "D:AGUJA 21G", spa_description: "AGUJA 21G", prd_id: 8, spa_invoice_units: 100, spa_product_units: 1 }]);
    readInvoicePhoto.mockResolvedValue(parsed([row({ code: "AG21", desc: "AGUJA 21G", qty: 150, unit: 71.87 })]));
    const [line] = (await service.readInvoice({ buffer: JPEG, useId: 1 })).rows;
    expect(line).toMatchObject({ quantity: 150, unitCost: "71.87" });
    expect(line.warnings).toContain("La cantidad no da entera con la equivalencia: revísala.");
  });

  it("un lote ya recibido se propone como está guardado y avisa si el vencimiento es otro", async () => {
    prismaMock.tbl_inventory_lots.findMany.mockResolvedValue([
      { lot_id: 1, lot_number: "HD-260-625", lot_expiry_date: new Date("2027-04-30T00:00:00Z"), pur_id: null, lot_create_at: new Date(), bra_id: null, lab_id: null, lot_sanitary_registration: null },
    ]);
    readInvoicePhoto.mockResolvedValue(parsed([row()]));
    const [line] = (await service.readInvoice({ buffer: JPEG, useId: 1 })).rows;
    expect(line).toMatchObject({ lotNumber: "HD-260-625", expiryDate: "2027-04-30" });
    expect(line.warnings).toContain("El lote HD-260-625 ya está registrado con vencimiento 2027-04-30; la factura dice 2027-05-31.");
  });

  it("avisos: sin producto, renglón que no cuadra, suma, conteo de renglones y proveedor", async () => {
    prismaMock.tbl_suppliers.findMany.mockResolvedValue([]);
    readInvoicePhoto.mockResolvedValue(parsed([row({ desc: "TERMOMETRO DIGITAL", flag: "alerta", qty: null })], { sum: false, items: 2 }));
    const result = await service.readInvoice({ buffer: JPEG, useId: 1 });
    expect(result.rows[0]).toMatchObject({ mark: "NONE", product: null, quantity: null });
    expect(result.rows[0].warnings).toEqual(["El renglón no cuadra con la factura.", "No se leyó la cantidad."]);
    expect(result.warnings).toEqual([
      "No se reconoció el proveedor: elígelo.",
      "La factura dice 2 renglones y se leyeron 1.",
      "La suma de los renglones no coincide con el total impreso de la factura.",
    ]);
  });

  it("el código de la factura no reconoce nada: solo cuenta el nombre", async () => {
    prismaMock.tbl_supplier_product_aliases.findMany.mockResolvedValue([{ spa_key: "D:AGUJA 21G", spa_description: "AGUJA 21G", prd_id: 8, spa_invoice_units: 1, spa_product_units: 1 }]);
    prismaMock.tbl_product_barcodes.findMany.mockResolvedValue([{ pbc_code: "07701234567890", prd_id: 8 }]);
    readInvoicePhoto.mockResolvedValue(parsed([row({ code: "7701234567890", desc: "GASA ESTERIL" })]));
    const [line] = (await service.readInvoice({ buffer: JPEG, useId: 1 })).rows;
    expect(line).toMatchObject({ mark: "SUGGESTED", product: { value: 7 } });
    expect(prismaMock.tbl_product_barcodes.findMany).not.toHaveBeenCalled();
  });

  it("descripción casi igual a una aprendida: sugiere el producto aprendido, no el del catálogo", async () => {
    prismaMock.tbl_supplier_product_aliases.findMany.mockResolvedValue([{ spa_key: "D:GASA ESTERIL 10X10 CAJA", spa_description: "GASA ESTERIL 10X10 CAJA", prd_id: 8, spa_invoice_units: 1, spa_product_units: 1 }]);
    readInvoicePhoto.mockResolvedValue(parsed([row({ desc: "GASA ESTER1L 10X10 CAJA" })]));
    const [line] = (await service.readInvoice({ buffer: JPEG, useId: 1 })).rows;
    expect(line).toMatchObject({ mark: "SUGGESTED", product: { value: 8 } });
  });

  it("convertir unidades a mano: entera, o 400", () => {
    expect(service.convertInvoiceUnits({ quantity: 500, unitCost: "1200.00", invoiceUnits: 50, productUnits: 1 })).toEqual({ quantity: 10, unitCost: "60000.00" });
    expect(service.convertInvoiceUnits({ quantity: 1, unitCost: "227900", invoiceUnits: 1, productUnits: 100 })).toEqual({ quantity: 100, unitCost: "2279.00" });
    expect(() => service.convertInvoiceUnits({ quantity: 7, unitCost: "1", invoiceUnits: 2, productUnits: 1 })).toThrow("La cantidad no da entera con la equivalencia: revísala.");
    expect(() => service.convertInvoiceUnits({ quantity: 7, unitCost: "1", invoiceUnits: 0, productUnits: 1 })).toThrow("La equivalencia debe ser un entero entre 1 y 100000.");
  });
});

describe("invoiceReading.service: XML de la factura electrónica (DESGLOSE_LECTURA_XML)", () => {
  const xml = (nit, lines) =>
    Buffer.from(`<Invoice xmlns:cac="c" xmlns:cbc="b"><cbc:ID>FRE72397</cbc:ID><cbc:IssueDate>2026-10-29</cbc:IssueDate>
      <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>NUEVO S.A.S.</cbc:RegistrationName><cbc:CompanyID>${nit}</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
      ${lines}<cac:LegalMonetaryTotal><cbc:LineExtensionAmount>10000.00</cbc:LineExtensionAmount></cac:LegalMonetaryTotal></Invoice>`);
  const gauze = `<cac:InvoiceLine><cbc:InvoicedQuantity>2</cbc:InvoicedQuantity><cbc:LineExtensionAmount>10000.00</cbc:LineExtensionAmount>
      <cac:Item><cbc:Description>GASA ESTERIL</cbc:Description><cac:StandardItemIdentification><cbc:ID>7701234567890</cbc:ID></cac:StandardItemIdentification></cac:Item>
      <cac:Price><cbc:PriceAmount>5000.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`;

  it("proveedor por el NIT, producto por el código de barras y la misma propuesta que la foto", async () => {
    prismaMock.tbl_product_barcodes.findMany.mockResolvedValue([{ pbc_code: "07701234567890", prd_id: 8 }]);
    const result = await service.readInvoiceFile({ buffer: xml("900304556", gauze) });
    expect(result).toMatchObject({ supId: 3, supplierName: "MEDICAL", invoiceNumber: "FRE-72397", printedDate: "2026-10-29", warnings: [] });
    expect(result.rows[0]).toMatchObject({ mark: "RECOGNIZED", quantity: 2, unitCost: "5000.00", vatRate: "0.00", discountPercent: "0.00", product: { value: 8 } });
    expect(result.rows[0].source.key).toBe("D:GASA ESTERIL");
    expect(readInvoicePhoto).not.toHaveBeenCalled();
  });

  it("proveedor sin registrar: aviso con su nombre y NIT", async () => {
    const result = await service.readInvoiceFile({ buffer: xml("811000111", gauze) });
    expect(result.supId).toBeNull();
    expect(result.warnings).toEqual(["El proveedor NUEVO S.A.S. (NIT 811000111) no está registrado: créalo o elígelo."]);
  });

  it("archivo vacío, grande o que no es factura → 400 con su mensaje", async () => {
    await expect(service.readInvoiceFile({ buffer: Buffer.alloc(0) })).rejects.toMatchObject({ statusCode: 400, message: "Elige el XML o el .zip de la factura." });
    await expect(service.readInvoiceFile({ buffer: Buffer.alloc(service.MAX_FILE_BYTES + 1, 0x3c) })).rejects.toMatchObject({ statusCode: 400, message: "El archivo debe pesar máximo 5 MB." });
    await expect(service.readInvoiceFile({ buffer: Buffer.from("<CreditNote/>") })).rejects.toMatchObject({ statusCode: 400, message: "El archivo no es una factura electrónica de venta." });
  });
});
