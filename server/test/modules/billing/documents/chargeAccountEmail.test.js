import { jest } from "@jest/globals";
import { createPrismaMock } from "../../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
jest.unstable_mockModule("../../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
const { renderChargeAccountEmail, emailDate } = await import("../../../../src/modules/billing/documents/chargeAccountEmail.js");

const document = {
  numberText: "CC-6325",
  issueDate: "2026-12-02",
  dueDate: "2026-12-09",
  total: "150000.00",
  customer: { businessName: "CLÍNICA <SAN> JOSÉ & CÍA" },
  issuer: {
    COMPANY_TRADE_NAME: "INSUMO MÉDICO-HOSPITALARIO",
    COMPANY_ISSUER_NAME: "LUIS FERNANDO SOLANO A.",
    COMPANY_NIT: "85.469.217-4",
    COMPANY_BANK_ACCOUNT: "CUENTA DE AHORRO N. 268-707-405-99 BANCOLOMBIA",
    COMPANY_MOBILE: "304 387 7788",
    COMPANY_PHONE: "",
    COMPANY_EMAIL: "empresa@example.com",
  },
};

describe("correo de la cuenta de cobro (DESGLOSE_CORREO_ETAPA_B, B2)", () => {
  it("asunto con el número y el nombre comercial; sin nombre, solo el número", () => {
    expect(renderChargeAccountEmail({ document }).subject).toBe("Cuenta de cobro CC-6325 — INSUMO MÉDICO-HOSPITALARIO");
    expect(renderChargeAccountEmail({ document: { ...document, issuer: {} } }).subject).toBe("Cuenta de cobro CC-6325");
  });

  it("fechas como dd/mm/aaaa", () => {
    expect(emailDate("2026-12-09")).toBe("09/12/2026");
    expect(emailDate(null)).toBe("");
  });

  it("el HTML escapa los datos del cliente y trae total, vencimiento y cuenta bancaria", () => {
    const { html } = renderChargeAccountEmail({ document });
    expect(html).toContain("CLÍNICA &lt;SAN&gt; JOSÉ &amp; CÍA");
    expect(html).not.toContain("<SAN>");
    expect(html).toContain("$150.000");
    expect(html).toContain("09/12/2026");
    expect(html).toContain("BANCOLOMBIA");
  });

  it("el logo incrustado solo aparece si existe", () => {
    expect(renderChargeAccountEmail({ document, hasLogo: true }).html).toContain('src="cid:logo"');
    expect(renderChargeAccountEmail({ document, hasLogo: false }).html).not.toContain("cid:logo");
  });

  it("el texto plano trae lo mismo, sin líneas vacías de datos que faltan", () => {
    const { text } = renderChargeAccountEmail({ document });
    expect(text).toContain("Total a pagar: $150.000");
    expect(text).toContain("Pago por transferencia: CUENTA DE AHORRO");
    expect(text).toContain("NIT 85.469.217-4");
    expect(text).not.toContain("undefined");
  });
});
