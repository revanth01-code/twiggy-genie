import { describe, expect, it } from "vitest";
import { createOpaqueToken, hashSnapshot, hashToken } from "../src/confirmations/confirmation.service.js";

describe("order confirmations", () => {
  it("creates opaque tokens and stores only hashes", () => {
    const token = createOpaqueToken();
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(hashToken(token)).not.toBe(token);
  });

  it("hashes canonical snapshots deterministically", () => {
    const snapshot = {
      dishIdsAndQuantities: [
        { dishId: "D0001", quantity: 2 },
        { dishId: "D0002", quantity: 1 }
      ].sort((a, b) => a.dishId.localeCompare(b.dishId)),
      totalPaise: 50000
    };
    expect(hashSnapshot(snapshot)).toBe(hashSnapshot(JSON.parse(JSON.stringify(snapshot))));
  });
});
