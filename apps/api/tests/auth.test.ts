import bcrypt from "bcrypt";
import { describe, expect, it } from "vitest";

describe("password hashing dependency", () => {
  it("hashes passwords and rejects a different password", async () => {
    const password = "test-password-for-hashing";
    const passwordHash = await bcrypt.hash(password, 4);

    expect(passwordHash).not.toBe(password);
    await expect(bcrypt.compare(password, passwordHash)).resolves.toBe(true);
    await expect(bcrypt.compare("different-test-password", passwordHash)).resolves.toBe(false);
  });
});
