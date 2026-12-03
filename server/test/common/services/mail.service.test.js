import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Sin SMTP_HOST: modo vista previa (DEC-041). La contraseña se fija para comprobar que no se filtra.
process.env.SMTP_HOST = "";
process.env.SMTP_PASS = "clave-secreta-smtp";
const { sendMail, describeMailError } = await import("../../../src/common/services/mail.service.js");

describe("mail.service (DEC-041)", () => {
  let dir;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "mail-preview-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("sin SMTP_HOST no envía: guarda el .eml con el adjunto y el .html", async () => {
    const result = await sendMail(
      {
        to: "cliente@example.com",
        cc: "empresa@example.com",
        subject: "Cuenta de cobro CC-6325",
        html: "<p>Hola</p>",
        text: "Hola",
        attachments: [{ filename: "CC-6325.pdf", content: Buffer.from("%PDF-1.4"), contentType: "application/pdf" }],
      },
      { previewDir: dir }
    );

    expect(result.preview).toBe(true);
    const files = await readdir(dir);
    expect(files.filter((f) => f.endsWith(".eml"))).toHaveLength(1);
    expect(files.filter((f) => f.endsWith(".html"))).toHaveLength(1);
    const eml = await readFile(path.join(dir, files.find((f) => f.endsWith(".eml"))), "utf8");
    expect(eml).toMatch(/To: cliente@example\.com/);
    expect(eml).toMatch(/Subject: Cuenta de cobro CC-6325/);
    expect(eml).toMatch(/filename=CC-6325\.pdf/);
    const html = await readFile(path.join(dir, files.find((f) => f.endsWith(".html"))), "utf8");
    expect(html).toMatch(/no se envió/);
    expect(html).toMatch(/<p>Hola<\/p>/);
  });

  it("describeMailError oculta la contraseña del SMTP y recorta a 500 caracteres", () => {
    expect(describeMailError(new Error("Invalid login clave-secreta-smtp"))).toBe("Invalid login ***");
    expect(describeMailError({ response: "x".repeat(800) })).toHaveLength(500);
    expect(describeMailError(undefined)).toMatch(/Error desconocido/);
  });
});
