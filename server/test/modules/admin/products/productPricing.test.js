import { jest } from "@jest/globals";
import { Prisma } from "@prisma/client";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: createPrismaMock() }));
const { assertSinglePricePerProduct, calculateSalePrice } = await import("../../../../src/modules/admin/products/productPricing.js");
const { applySalePrices } = await import("../../../../src/modules/admin/products/products.service.js");

const D = (v) => new Prisma.Decimal(v);
const ctx = { useId: 1, ip: "::1", operationId: "op" };

describe("calculateSalePrice (vista previa, SPEC_PRECIO_GANANCIA)", () => {
  it("con el porcentaje devuelve el precio redondeado a peso", () => {
    expect(calculateSalePrice({ cost: "50000", percent: "20" })).toEqual({ price: "60000.00", percent: "20.00" });
  });

  it("con el precio devuelve el porcentaje, negativo si queda por debajo del costo", () => {
    expect(calculateSalePrice({ cost: "50000", price: "48500" })).toEqual({ price: "48500.00", percent: "-3.00" });
  });

  it("sin costo: con el precio no hay porcentaje; con el porcentaje, 400", () => {
    expect(calculateSalePrice({ cost: null, price: "100" })).toEqual({ price: "100.00", percent: null });
    expect(() => calculateSalePrice({ cost: "0", percent: "10" })).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

describe("assertSinglePricePerProduct", () => {
  it("dos precios distintos del mismo producto dan 400; iguales pasan", () => {
    expect(() => assertSinglePricePerProduct([{ prdId: 1, code: "35", price: D("100") }, { prdId: 1, code: "35", price: D("100.00") }])).not.toThrow();
    expect(() => assertSinglePricePerProduct([{ prdId: 1, code: "35", price: D("100") }, { prdId: 1, code: "35", price: D("101") }])).toThrow(
      expect.objectContaining({ statusCode: 400, message: "35 tiene dos precios de venta distintos." })
    );
  });
});

describe("applySalePrices (INV-P1)", () => {
  it("actualiza el producto y escribe la bitácora con el antes y el después", async () => {
    const tx = createPrismaMock();
    tx.tbl_products.findMany.mockResolvedValue([{ prd_id: 35, prd_sale_price: D("48500"), prd_profit_percent: null }]);
    const updated = await applySalePrices(tx, [{ prdId: 35, price: D("60000"), percent: D("20") }], ctx);
    expect(updated).toBe(1);
    expect(tx.tbl_products.update).toHaveBeenCalledWith(expect.objectContaining({ where: { prd_id: 35 } }));
    const rows = tx.tbl_audit_log.createMany.mock.calls[0][0].data;
    expect(rows).toEqual([
      expect.objectContaining({ aud_field: "prd_sale_price", aud_old_value: "48500.00", aud_new_value: "60000.00" }),
      expect.objectContaining({ aud_field: "prd_profit_percent", aud_old_value: null, aud_new_value: "20.00" }),
    ]);
  });

  it("sin cambios no escribe nada", async () => {
    const tx = createPrismaMock();
    tx.tbl_products.findMany.mockResolvedValue([{ prd_id: 35, prd_sale_price: D("60000"), prd_profit_percent: D("20") }]);
    expect(await applySalePrices(tx, [{ prdId: 35, price: D("60000.00"), percent: D("20.00") }], ctx)).toBe(0);
    expect(tx.tbl_products.update).not.toHaveBeenCalled();
    expect(tx.tbl_audit_log.createMany).not.toHaveBeenCalled();
  });
});
