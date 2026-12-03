// Recuperación de contraseña por correo (DEC-004; DESGLOSE_CORREO_ETAPA_C, C3).
import { jest } from "@jest/globals";
import bcrypt from "bcryptjs";
import { createPrismaMock } from "../../helpers/prisma.mock.js";

const prismaMock = createPrismaMock();
const sendMail = jest.fn().mockResolvedValue({ messageId: null, preview: true });
jest.unstable_mockModule("../../../src/common/configs/prismaClient.js", () => ({ prisma: prismaMock }));
jest.unstable_mockModule("../../../src/common/services/mail.service.js", () => ({ sendMail }));
const { forgotPassword, resetPassword, deleteExpiredResetCodes, FORGOT_PASSWORD_MESSAGE, INVALID_RESET_CODE } = await import("../../../src/modules/auth/auth.service.js");
const { hashResetCode, RESET_CODE_TTL_MS } = await import("../../../src/common/utils/resetCode.utils.js");

const NOW = new Date("2026-12-02T15:00:00Z");
const USER = { use_id: 3, use_email: "ana@example.com", sta_id: 1 };
const flush = () => new Promise((resolve) => setImmediate(resolve));
const auditOperations = () => prismaMock.tbl_audit_log.createMany.mock.calls.flatMap((c) => c[0].data.map((r) => r.aud_operation));
const resetRow = (overrides = {}) => ({ use_id: 3, pwr_code_hash: hashResetCode(3, "123456"), pwr_expires_at: new Date(NOW.getTime() + RESET_CODE_TTL_MS), pwr_attempts: 1, ...overrides });

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.tbl_audit_log.createMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_settings.findUnique.mockResolvedValue({ set_value: "INSUMO MÉDICO" });
  prismaMock.tbl_password_resets.findUnique.mockResolvedValue(null);
  prismaMock.tbl_password_resets.upsert.mockResolvedValue({});
  prismaMock.tbl_password_resets.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_password_resets.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_users.update.mockResolvedValue({});
  prismaMock.tbl_login_attempts.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.tbl_sessions.deleteMany.mockResolvedValue({ count: 2 });
});

describe("forgotPassword", () => {
  it("cuenta activa: guarda solo el hash, 15 minutos, y envía el código por correo después de responder", async () => {
    prismaMock.tbl_users.findFirst.mockResolvedValue(USER);
    const result = await forgotPassword({ email: "ana@example.com", ip: "::1", now: NOW });

    expect(result).toEqual({ message: FORGOT_PASSWORD_MESSAGE });
    expect(prismaMock.$queryRawUnsafe.mock.calls[0][0]).toMatch(/tbl_users .*FOR UPDATE/);
    const { create } = prismaMock.tbl_password_resets.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ use_id: 3, pwr_attempts: 0, pwr_expires_at: new Date(NOW.getTime() + RESET_CODE_TTL_MS) });
    expect(create.pwr_code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(result)).not.toMatch(/\d{6}/);

    await flush();
    await flush();
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe("ana@example.com");
    const code = /\b(\d{6})\b/.exec(mail.text)[1];
    expect(hashResetCode(3, code)).toBe(create.pwr_code_hash);
    expect(mail.subject).toContain("INSUMO MÉDICO");
    expect(auditOperations()).toContain("RECUPERACION_SOLICITADA");
  });

  it("cuenta inexistente o inactiva: la misma respuesta, sin código ni correo", async () => {
    for (const user of [null, { ...USER, sta_id: 2 }]) {
      prismaMock.tbl_users.findFirst.mockResolvedValue(user);
      await expect(forgotPassword({ email: "x@example.com", ip: "::1", now: NOW })).resolves.toEqual({ message: FORGOT_PASSWORD_MESSAGE });
    }
    await flush();
    expect(prismaMock.tbl_password_resets.upsert).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("tarda al menos 300 ms aunque la cuenta no exista", async () => {
    prismaMock.tbl_users.findFirst.mockResolvedValue(null);
    const started = Date.now();
    await forgotPassword({ email: "x@example.com", ip: "::1", now: NOW });
    expect(Date.now() - started).toBeGreaterThanOrEqual(295);
  });

  it("dentro de la pausa de 60 s no genera otro código ni reenvía", async () => {
    prismaMock.tbl_users.findFirst.mockResolvedValue(USER);
    prismaMock.tbl_password_resets.findUnique.mockResolvedValue({ pwr_expires_at: new Date(NOW.getTime() + RESET_CODE_TTL_MS - 30_000) });
    await expect(forgotPassword({ email: "ana@example.com", ip: "::1", now: NOW })).resolves.toEqual({ message: FORGOT_PASSWORD_MESSAGE });
    await flush();
    expect(prismaMock.tbl_password_resets.upsert).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("un error interno tampoco se revela", async () => {
    prismaMock.tbl_users.findFirst.mockRejectedValue(new Error("BD caída"));
    await expect(forgotPassword({ email: "ana@example.com", ip: "::1", now: NOW })).resolves.toEqual({ message: FORGOT_PASSWORD_MESSAGE });
  });
});

describe("resetPassword", () => {
  beforeEach(() => {
    prismaMock.tbl_users.findFirst.mockResolvedValue({ use_id: 3 });
    prismaMock.tbl_password_resets.findUnique.mockResolvedValue(resetRow());
  });

  it("código correcto: cambia la contraseña sin autor, borra código y bloqueo, cierra todas las sesiones", async () => {
    const result = await resetPassword({ email: "ana@example.com", code: "123456", newPassword: "nueva1234", ip: "::1", now: NOW });

    expect(result.message).toMatch(/restablecida/);
    const { data } = prismaMock.tbl_users.update.mock.calls[0][0];
    expect(data.use_update_by).toBeNull();
    expect(await bcrypt.compare("nueva1234", data.use_password)).toBe(true);
    expect(prismaMock.tbl_password_resets.deleteMany.mock.calls[0][0].where).toMatchObject({ use_id: 3, pwr_code_hash: resetRow().pwr_code_hash });
    expect(prismaMock.tbl_login_attempts.deleteMany).toHaveBeenCalledWith({ where: { use_id: 3 } });
    expect(prismaMock.tbl_sessions.deleteMany.mock.calls[0][0].where).toEqual({ use_id: 3 });
    expect(auditOperations()).toEqual(expect.arrayContaining(["CONTRASENA_RESTABLECIDA", "SESION_REVOCADA"]));
  });

  it("el intento se descuenta en su propia transacción, antes de comparar", async () => {
    await expect(resetPassword({ email: "ana@example.com", code: "999999", newPassword: "nueva1234", ip: "::1", now: NOW })).rejects.toMatchObject({
      statusCode: 400,
      message: INVALID_RESET_CODE,
    });
    expect(prismaMock.tbl_password_resets.updateMany.mock.calls[0][0]).toMatchObject({
      where: { use_id: 3, pwr_attempts: { lt: 5 }, pwr_expires_at: { gt: NOW } },
      data: { pwr_attempts: { increment: 1 } },
    });
    // Dos transacciones distintas: el descuento no se deshace con el fallo.
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.tbl_users.update).not.toHaveBeenCalled();
    expect(auditOperations()).toContain("RECUPERACION_FALLIDA");
  });

  it("agotado, vencido o sin código: el mismo 400 aunque el código sea el correcto", async () => {
    prismaMock.tbl_password_resets.updateMany.mockResolvedValue({ count: 0 });
    await expect(resetPassword({ email: "ana@example.com", code: "123456", newPassword: "nueva1234", ip: "::1", now: NOW })).rejects.toMatchObject({
      statusCode: 400,
      message: INVALID_RESET_CODE,
    });
    expect(prismaMock.tbl_users.update).not.toHaveBeenCalled();
  });

  it("cuenta inexistente: el mismo 400, sin tocar códigos", async () => {
    prismaMock.tbl_users.findFirst.mockResolvedValue(null);
    await expect(resetPassword({ email: "x@example.com", code: "123456", newPassword: "nueva1234", ip: "::1", now: NOW })).rejects.toMatchObject({
      statusCode: 400,
      message: INVALID_RESET_CODE,
    });
    expect(prismaMock.tbl_password_resets.updateMany).not.toHaveBeenCalled();
  });

  it("si otra petición usó o reemplazó el código mientras tanto, no cambia la contraseña", async () => {
    prismaMock.tbl_password_resets.deleteMany.mockResolvedValue({ count: 0 });
    await expect(resetPassword({ email: "ana@example.com", code: "123456", newPassword: "nueva1234", ip: "::1", now: NOW })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.tbl_users.update).not.toHaveBeenCalled();
  });
});

describe("deleteExpiredResetCodes", () => {
  it("borra los vencidos hace más de un día", async () => {
    prismaMock.tbl_password_resets.deleteMany.mockResolvedValue({ count: 4 });
    await expect(deleteExpiredResetCodes({ now: NOW })).resolves.toEqual({ deleted: 4 });
    expect(prismaMock.tbl_password_resets.deleteMany.mock.calls[0][0].where.pwr_expires_at.lt).toEqual(new Date(NOW.getTime() - 86_400_000));
  });
});
