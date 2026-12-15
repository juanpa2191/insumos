// Factura electrónica mínima armada según el anexo técnico DIAN (UBL 2.1), con datos inventados.

export const COMPANY_NIT = "85.469.217-4";

/** CUFE de prueba: 96 caracteres hexadecimales que dependen de la semilla. */
export const cufe = (seed) => Number(seed).toString(16).padStart(96, "a");

export const invoiceXml = ({ seed = 1, number = `FE${seed}`, prefix = "FE", issueDate = "2027-01-15", buyer = "85469217", supplierNit = "900304556", uuid = cufe(seed) } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:cac" xmlns:cbc="urn:cbc" xmlns:ext="urn:ext" xmlns:sts="urn:sts">
  <ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><sts:Prefix>${prefix}</sts:Prefix></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
  <cbc:ID>${number}</cbc:ID>
  <cbc:UUID schemeID="1" schemeName="CUFE-SHA384">${uuid}</cbc:UUID>
  <cbc:IssueDate>${issueDate}</cbc:IssueDate>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>MEDICAL SUPPLIES S.A.S.</cbc:RegistrationName><cbc:CompanyID schemeID="3">${supplierNit}</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>EMPRESA DE PRUEBA</cbc:RegistrationName><cbc:CompanyID schemeID="4">${buyer}</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingCustomerParty>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="94">3</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="COP">30000.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Description>ROLLO GASA 100 YDS</cbc:Description><cac:ItemInstance><cac:LotIdentification><cbc:LotNumberID>L-1</cbc:LotNumberID><cbc:ExpiryDate>2031-06-24</cbc:ExpiryDate></cac:LotIdentification></cac:ItemInstance></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="COP">10000.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="COP">30000.00</cbc:LineExtensionAmount><cbc:PayableAmount currencyID="COP">30000.00</cbc:PayableAmount></cac:LegalMonetaryTotal>
</Invoice>`;

export const attachedDocumentXml = (inner) =>
  `<?xml version="1.0" encoding="UTF-8"?><AttachedDocument xmlns="urn:ad" xmlns:cac="urn:cac" xmlns:cbc="urn:cbc"><cbc:ID>1</cbc:ID><cac:Attachment><cac:ExternalReference><cbc:Description><![CDATA[${inner}]]></cbc:Description></cac:ExternalReference></cac:Attachment></AttachedDocument>`;
