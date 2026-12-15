import {
  allocationTotal,
  assertCanAttach,
  assertTransition,
  assertWithinBalance,
  attachmentKind,
  attachmentName,
  invoiceBalance,
  parsePaymentNumber,
  paymentNumber,
  resolveAllocation,
} from "../../../../src/modules/purchasing/supplierPayments/supplierPaymentsTerms.js";
import { toMoney } from "../../../../src/common/utils/money.utils.js";

describe("número del pago", () => {
  it("se muestra y se lee con o sin prefijo", () => {
    expect(paymentNumber(12)).toBe("PP-000012");
    expect(["PP-000012", "pp-12", " 12 "].map(parsePaymentNumber)).toEqual([12, 12, 12]);
    expect(parsePaymentNumber("C-12")).toBeNull();
  });
});

describe("estado de pago de una factura", () => {
  it.each([
    ["1000.00", null, { paid: "0.00", balance: "1000.00", paymentState: "PENDING", paymentStateName: "Pendiente" }],
    ["1000.00", "0.01", { paid: "0.01", balance: "999.99", paymentState: "PARTIAL", paymentStateName: "Abonada" }],
    ["1000.00", "1000.00", { paid: "1000.00", balance: "0.00", paymentState: "PAID", paymentStateName: "Pagada" }],
    ["0.00", null, { paid: "0.00", balance: "0.00", paymentState: "PAID", paymentStateName: "Pagada" }],
  ])("total %s con %s pagado", (total, paid, expected) => {
    expect(invoiceBalance(total, paid)).toEqual(expected);
  });
});

describe("reparto del pago", () => {
  it("suma exacto y la vista previa cuenta lo vacío como 0", () => {
    const { rows, total } = resolveAllocation([
      { purId: 1, amount: "0.10" },
      { purId: 2, amount: "0.20" },
    ]);
    expect(total.toFixed(2)).toBe("0.30");
    expect(rows.map((row) => row.pur_id)).toEqual([1, 2]);
    expect(allocationTotal([{ amount: "10.50" }, { amount: "" }, {}])).toBe("10.50");
  });

  it.each([
    ["sin facturas", [], "Elige al menos una factura para el pago."],
    ["repetida", [{ purId: 1, amount: "1" }, { purId: 1, amount: "2" }], "Una factura está dos veces en el pago."],
    ["en cero", [{ purId: 1, amount: "0.00" }], "El valor de cada factura debe ser mayor que 0."],
  ])("%s: 400", (_name, invoices, message) => {
    expect(() => resolveAllocation(invoices)).toThrow(expect.objectContaining({ statusCode: 400, message }));
  });

  it("acepta el saldo exacto y rechaza un centavo más", () => {
    const purchasesById = new Map([[1, { pur_total: "1500.00", pur_invoice_number: "FE-1" }]]);
    const paidById = new Map([[1, toMoney("500")]]);
    const check = (amount) => () => assertWithinBalance({ rows: [{ pur_id: 1, spi_amount: toMoney(amount) }], purchasesById, paidById });
    expect(check("1000.00")).not.toThrow();
    expect(check("1000.01")).toThrow(expect.objectContaining({ statusCode: 400, message: "El pago supera el saldo de la factura FE-1: debe $1.000,00." }));
  });
});

describe("estados", () => {
  it("un pago registrado se anula y cambia sus soportes; uno anulado, no", () => {
    expect(assertTransition("cancel", "REGISTERED").to).toBe("CANCELLED");
    expect(() => assertTransition("cancel", "CANCELLED")).toThrow(expect.objectContaining({ statusCode: 409, message: "El pago ya está anulado." }));
    expect(() => assertTransition("edit", "REGISTERED")).toThrow(expect.objectContaining({ statusCode: 409 }));
    expect(() => assertCanAttach("REGISTERED")).not.toThrow();
    expect(() => assertCanAttach("CANCELLED")).toThrow(expect.objectContaining({ statusCode: 409 }));
  });
});

describe("soportes", () => {
  it("reconoce el archivo por su firma, no por el nombre", () => {
    expect(attachmentKind(Buffer.from("%PDF-1.7"))).toBe("pdf");
    expect(attachmentKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image");
    expect(attachmentKind(Buffer.from("<html><script>"))).toBeNull();
    expect(attachmentKind(Buffer.alloc(0))).toBeNull();
  });

  it("limpia el nombre y le pone la extensión de lo guardado", () => {
    expect(attachmentName("Consignación 12.PNG", "image")).toBe("Consignación 12.jpg");
    expect(attachmentName('../../x"; y.exe', "pdf")).toBe(".. .. x y.pdf");
    expect(attachmentName(null, "image")).toBe("soporte.jpg");
  });
});
