import { validationResult } from "express-validator";
import { getSupplierInvoicePrefixesSchema, savePurchaseSchema } from "../../../../src/modules/purchasing/purchases/purchases.validation.js";

const run = async (schema, { query = {}, body = {} }) => {
  const req = { query, body };
  for (const rule of schema) await rule.run(req);
  return validationResult(req).array().map((e) => e.msg);
};

describe("validación de compras: número de factura con sigla", () => {
  it("solo la sigla, sin número, se rechaza con un mensaje claro", async () => {
    expect(await run(savePurchaseSchema, { body: { invoiceNumber: "fem-" } })).toContain("Escribe el número de la factura, no solo la sigla.");
    expect(await run(savePurchaseSchema, { body: { invoiceNumber: "FEVM-746-090" } })).not.toContain("Escribe el número de la factura, no solo la sigla.");
  });

  it("siglas del proveedor: el proveedor es obligatorio", async () => {
    expect(await run(getSupplierInvoicePrefixesSchema, { query: { supId: "4" } })).toEqual([]);
    expect(await run(getSupplierInvoicePrefixesSchema, { query: {} })).not.toEqual([]);
  });
});
