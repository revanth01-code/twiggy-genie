import { describe, expect, it } from "vitest";
import { nextStatus, nextTransitionTime } from "../src/simulator/transition-policy.js";

describe("order simulator transition policy", () => {
  it("supports the exact lifecycle without skips", () => {
    expect(nextStatus("PLACED")).toBe("ACCEPTED");
    expect(nextStatus("ACCEPTED")).toBe("PREPARING");
    expect(nextStatus("PREPARING")).toBe("OUT_FOR_DELIVERY");
    expect(nextStatus("OUT_FOR_DELIVERY")).toBe("DELIVERED");
    expect(nextStatus("DELIVERED")).toBeNull();
    expect(nextStatus("CANCELLED")).toBeNull();
  });

  it("uses accelerated absolute simulator timings", () => {
    const placed = new Date("2026-01-01T00:00:00.000Z");
    expect(nextTransitionTime("PLACED", placed)?.toISOString()).toBe("2026-01-01T00:00:05.000Z");
    expect(nextTransitionTime("ACCEPTED", placed)?.toISOString()).toBe("2026-01-01T00:00:10.000Z");
    expect(nextTransitionTime("PREPARING", placed)?.toISOString()).toBe("2026-01-01T00:00:25.000Z");
    expect(nextTransitionTime("OUT_FOR_DELIVERY", placed)?.toISOString()).toBe("2026-01-01T00:00:45.000Z");
  });
});
