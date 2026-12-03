import { generateResetCode, hashResetCode, sameResetHash } from "../../../src/common/utils/resetCode.utils.js";

describe("resetCode.utils (DEC-004)", () => {
  it("genera 6 dígitos, con ceros a la izquierda", () => {
    for (let i = 0; i < 200; i += 1) expect(generateResetCode()).toMatch(/^\d{6}$/);
  });

  it("el hash depende del usuario y del código, y no contiene el código", () => {
    const hash = hashResetCode(7, "004821");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("004821");
    expect(hashResetCode(7, "004821")).toBe(hash);
    expect(hashResetCode(8, "004821")).not.toBe(hash);
    expect(hashResetCode(7, "004822")).not.toBe(hash);
  });

  it("compara hashes en tiempo constante y rechaza valores mal formados", () => {
    const hash = hashResetCode(7, "123456");
    expect(sameResetHash(hash, hashResetCode(7, "123456"))).toBe(true);
    expect(sameResetHash(hash, hashResetCode(7, "123457"))).toBe(false);
    expect(sameResetHash(hash, "abc")).toBe(false);
    expect(sameResetHash(null, hash)).toBe(false);
  });
});
