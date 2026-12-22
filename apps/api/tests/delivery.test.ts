import { describe, expect, it } from "vitest";
import { haversineDistanceKm } from "../src/delivery/distance.js";
import { travelMinutes, estimatedEtaMinutes } from "../src/delivery/eta.service.js";

describe("delivery calculations", () => {
  it("calculates Haversine distance", () => {
    const distance = haversineDistanceKm(12.96801, 77.58710, 12.92857, 77.59342);
    expect(distance).toBeGreaterThan(4);
    expect(distance).toBeLessThan(5);
  });

  it("rounds travel minutes upward", () => {
    expect(travelMinutes(10, 20)).toBe(30);
    expect(travelMinutes(10.1, 20)).toBe(31);
  });

  it("adds maximum preparation time to travel for ETA", () => {
    expect(estimatedEtaMinutes(12.92857, 77.59342, 12.96801, 77.58710, 18))
      .toBeGreaterThanOrEqual(19);
  });
});
