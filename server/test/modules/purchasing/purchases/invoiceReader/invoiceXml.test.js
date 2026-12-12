import { deflateRawSync } from "zlib";
import { readInvoiceXml, InvoiceFileError, XML_MESSAGES, fractionalQuantity } from "../../../../../src/modules/purchasing/purchases/invoiceReader/invoiceXml.js";
import { readXml, XmlReadError, textAt } from "../../../../../src/modules/purchasing/purchases/invoiceReader/xmlRead.js";
import { readZipXmlEntries, ZipReadError, MAX_ENTRY_BYTES } from "../../../../../src/modules/purchasing/purchases/invoiceReader/zipRead.js";

// Factura armada según el anexo técnico DIAN (UBL 2.1), con datos inventados.
const line = ({ id, qty = "3", price = "37010.00", base = null, total, allowance = "", vat = "19.00", item = "" }) => `
  <cac:InvoiceLine>
    <cbc:ID>${id}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="94">${qty}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="COP">${total}</cbc:LineExtensionAmount>
    ${allowance}
    <cac:TaxTotal><cbc:TaxAmount currencyID="COP">0</cbc:TaxAmount>
      <cac:TaxSubtotal><cbc:TaxableAmount currencyID="COP">${total}</cbc:TaxableAmount>
        <cac:TaxCategory><cbc:Percent>${vat}</cbc:Percent><cac:TaxScheme><cbc:ID>01</cbc:ID><cbc:Name>IVA</cbc:Name></cac:TaxScheme></cac:TaxCategory>
      </cac:TaxSubtotal></cac:TaxTotal>
    <cac:Item>${item}</cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="COP">${price}</cbc:PriceAmount>${base ? `<cbc:BaseQuantity unitCode="94">${base}</cbc:BaseQuantity>` : ""}</cac:Price>
  </cac:InvoiceLine>`;

const invoice = (lines, { total = null, id = "FE72397", prefix = "FE", nit = "900304556" } = {}) => `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2" xmlns:sts="dian:gov:co:facturaelectronica:Structures-2-1">
  <ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><sts:DianExtensions><sts:InvoiceControl>
    <sts:InvoiceAuthorization>18760000001</sts:InvoiceAuthorization>
    <sts:AuthorizedInvoices><sts:Prefix>${prefix}</sts:Prefix><sts:From>1</sts:From><sts:To>99999</sts:To></sts:AuthorizedInvoices>
  </sts:InvoiceControl></sts:DianExtensions></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
  <cbc:UBLVersionID>UBL 2.1</cbc:UBLVersionID>
  <cbc:ID>${id}</cbc:ID>
  <cbc:IssueDate>2026-10-29</cbc:IssueDate>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyName><cbc:Name>MEDICAL S.A.S.</cbc:Name></cac:PartyName>
    <cac:PartyTaxScheme><cbc:RegistrationName>MEDICAL SUPPLIES S.A.S. &amp; CIA</cbc:RegistrationName><cbc:CompanyID schemeID="3" schemeName="31">${nit}</cbc:CompanyID></cac:PartyTaxScheme>
  </cac:Party></cac:AccountingSupplierParty>
  ${lines.join("")}
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="COP">${total}</cbc:LineExtensionAmount></cac:LegalMonetaryTotal>
</Invoice>`;

const GAUZE = line({
  id: 1,
  total: "111030.00",
  vat: "0.00",
  item: `<cbc:Description>ROLLO GASA 100 YDS</cbc:Description><cac:SellersItemIdentification><cbc:ID>0187</cbc:ID></cac:SellersItemIdentification>
    <cac:ItemInstance><cac:LotIdentification><cbc:LotNumberID>HD-260-625</cbc:LotNumberID><cbc:ExpiryDate>2031-06-24</cbc:ExpiryDate></cac:LotIdentification></cac:ItemInstance>`,
});
const MASKS = line({
  id: 2,
  qty: "10.00",
  price: "4660.00",
  total: "41940.00",
  allowance: `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:MultiplierFactorNumeric>10.00</cbc:MultiplierFactorNumeric><cbc:Amount currencyID="COP">4660.00</cbc:Amount><cbc:BaseAmount currencyID="COP">46600.00</cbc:BaseAmount></cac:AllowanceCharge>`,
  item: `<cbc:Description>MASCARILLAS CJX50 LOTE HD260520 VENCE 19/05/2031</cbc:Description><cac:StandardItemIdentification><cbc:ID schemeID="010">7701234567890</cbc:ID></cac:StandardItemIdentification>`,
});

const toBuffer = (text) => Buffer.from(text, "utf8");

/** Zip mínimo en memoria: entradas guardadas (0) o comprimidas (8). */
const zip = (entries) => {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data, method = 8, flags = 0, declared = null } of entries) {
    const body = method === 8 ? deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(declared ?? data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(declared ?? data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
};

const fileError = (fn) => {
  try {
    fn();
  } catch (err) {
    return err instanceof InvoiceFileError ? err.message : `otro error: ${err.message}`;
  }
  return "sin error";
};

describe("xmlRead: lector estricto", () => {
  it("lee elementos, atributos, CDATA y entidades predefinidas y numéricas, sin prefijos", () => {
    const root = readXml(`<?xml version="1.0"?><!-- c --><a:R x="1 &amp; 2"><b:N>A &lt; B &#65;&#x42;</b:N><b:C><![CDATA[<x>&raw</x>]]></b:C><E/></a:R>`);
    expect(root.name).toBe("R");
    expect(root.attrs.x).toBe("1 & 2");
    expect(textAt(root, "N")).toBe("A < B AB");
    expect(textAt(root, "C")).toBe("<x>&raw</x>");
    expect(root.children.map((c) => c.name)).toEqual(["N", "C", "E"]);
  });

  it.each([
    ["DTD con entidad externa (XXE)", `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>`],
    ["entidad no declarada", "<r>&x;</r>"],
    ["etiquetas cruzadas", "<a><b></a></b>"],
    ["sin cerrar", "<a><b></b>"],
    ["dos raíces", "<a/><b/>"],
    ["texto suelto", "hola <a/>"],
  ])("rechaza %s", (_name, xml) => {
    expect(() => readXml(xml)).toThrow(XmlReadError);
  });

  it("rechaza un anidamiento excesivo", () => {
    expect(() => readXml(`${"<a>".repeat(80)}${"</a>".repeat(80)}`)).toThrow(XmlReadError);
  });
});

describe("zipRead: .zip en memoria", () => {
  it("devuelve solo los .xml, guardados o comprimidos", () => {
    const buffer = zip([
      { name: "fv.pdf", data: toBuffer("%PDF"), method: 0 },
      { name: "ad0900.xml", data: toBuffer("<a>1</a>") },
      { name: "__MACOSX/ad.xml", data: toBuffer("<x/>") },
      { name: "otro.XML", data: toBuffer("<b/>"), method: 0 },
    ]);
    expect(readZipXmlEntries(buffer)).toEqual([
      { name: "ad0900.xml", text: "<a>1</a>" },
      { name: "otro.XML", text: "<b/>" },
    ]);
  });

  it("corta una entrada que se infla más del tope (zip bomb)", () => {
    const bomb = zip([{ name: "bomba.xml", data: Buffer.alloc(MAX_ENTRY_BYTES + 1024, 0x20), declared: 10 }]);
    expect(bomb.length).toBeLessThan(MAX_ENTRY_BYTES / 100);
    expect(() => readZipXmlEntries(bomb)).toThrow(ZipReadError);
  });

  it("rechaza un .zip cifrado, cortado o con otro método", () => {
    expect(() => readZipXmlEntries(zip([{ name: "a.xml", data: toBuffer("<a/>"), flags: 1 }]))).toThrow(ZipReadError);
    expect(() => readZipXmlEntries(zip([{ name: "a.xml", data: toBuffer("<a/>") }]).subarray(0, 40))).toThrow(ZipReadError);
    const other = zip([{ name: "a.xml", data: toBuffer("<a/>"), method: 0 }]);
    other.writeUInt16LE(12, 30 + 5 + 4 + 10); // método 12 (bzip2) en el directorio central
    expect(() => readZipXmlEntries(other)).toThrow(ZipReadError);
  });
});

describe("readInvoiceXml: factura DIAN → renglones", () => {
  it("lee encabezado, renglones, descuento, IVA, lote, vencimiento y controles", () => {
    const read = readInvoiceXml(toBuffer(invoice([GAUZE, MASKS], { total: "152970.00" })));
    expect(read.supplier).toEqual({ nit: "900304556", name: "MEDICAL SUPPLIES S.A.S. & CIA" });
    expect(read.invoiceNumber).toBe("FE-72397");
    expect(read.printedDate).toBe("2026-10-29");
    expect(read.sum).toBe(true);
    expect(read.items).toBe(2);
    expect(read.rows[0]).toMatchObject({ qty: 3, unit: "37010.00", total: "111030.00", disc: "0", iva: "0.00", lot: "HD-260-625", exp: "2031-06-24", code: "0187", barcode: null, flag: null, extraWarnings: [] });
    expect(read.rows[1]).toMatchObject({ qty: 10, unit: "4660.00", total: "41940.00", disc: "10.00", iva: "19.00", lot: "HD260520", exp: "2031-05-19", code: "7701234567890", barcode: "7701234567890", flag: null });
  });

  it("la factura dentro del AttachedDocument, también en un .zip", () => {
    const attached = `<?xml version="1.0" encoding="UTF-8"?><AttachedDocument xmlns="urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
      <cbc:ID>123</cbc:ID><cac:Attachment><cac:ExternalReference><cbc:MimeCode>text/xml</cbc:MimeCode><cbc:EncodingCode>UTF-8</cbc:EncodingCode>
      <cbc:Description><![CDATA[${invoice([GAUZE], { total: "111030.00" })}]]></cbc:Description></cac:ExternalReference></cac:Attachment></AttachedDocument>`;
    expect(readInvoiceXml(toBuffer(attached)).rows).toHaveLength(1);
    const packed = zip([
      { name: "fe.pdf", data: toBuffer("%PDF-1.4"), method: 0 },
      { name: "ad.xml", data: toBuffer(attached) },
    ]);
    const read = readInvoiceXml(packed);
    expect(read.invoiceNumber).toBe("FE-72397");
    expect(read.rows[0].lot).toBe("HD-260-625");
  });

  it("valor por base de cantidad, descuento sin %, cantidad no entera y renglón que no cuadra", () => {
    const perHundred = line({ id: 1, qty: "300", price: "7187.00", base: "100", total: "21561.00", vat: "0" });
    const byAmount = line({
      id: 2,
      qty: "2",
      price: "1000.00",
      total: "1500.00",
      allowance: `<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:Amount>500.00</cbc:Amount></cac:AllowanceCharge>`,
    });
    const fractional = line({ id: 3, qty: "2.5", price: "100.00", total: "250.00" });
    const wrong = line({ id: 4, qty: "2", price: "100.00", total: "900.00" });
    const read = readInvoiceXml(toBuffer(invoice([perHundred, byAmount, fractional, wrong], { total: "1.00", id: "12345", prefix: "" })));
    expect(read.invoiceNumber).toBe("12345");
    expect(read.rows[0]).toMatchObject({ qty: 300, unit: "71.87", flag: null });
    expect(read.rows[1]).toMatchObject({ disc: "25.00", flag: null });
    expect(read.rows[2]).toMatchObject({ qty: null, flag: "sin comprobar", extraWarnings: [fractionalQuantity("2.5")] });
    expect(read.rows[3].flag).toBe("alerta");
    expect(read.sum).toBe(false);
  });

  it("prefijo con número y NIT con guion", () => {
    const read = readInvoiceXml(toBuffer(invoice([GAUZE], { total: "111030.00", id: "FV1 9001", prefix: "FV1", nit: "900.304.556-3" })));
    expect(read.invoiceNumber).toBe("FV1-9001");
    expect(read.supplier.nit).toBe("9003045563");
  });

  it.each([
    ["no es XML ni zip", toBuffer("hola"), XML_MESSAGES.invalidFile],
    ["XML con DTD", toBuffer(`<!DOCTYPE x [<!ENTITY a "b">]><Invoice/>`), XML_MESSAGES.unreadable],
    ["nota crédito", toBuffer("<CreditNote><ID>1</ID></CreditNote>"), XML_MESSAGES.notInvoice],
    ["zip sin factura", zip([{ name: "a.xml", data: toBuffer("<Otra/>") }]), XML_MESSAGES.zipNoInvoice],
    ["zip dañado", Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(30)]), XML_MESSAGES.zipBroken],
  ])("%s → mensaje claro", (_name, buffer, message) => {
    expect(fileError(() => readInvoiceXml(buffer))).toBe(message);
  });
});
