import { describe, expect, it } from "vitest";
import { effectiveBudget, effectiveExclusions, validateAllergens, validateDiet, validateQuantity } from "../src/safety/safety.service.js";
import type { SafetyUser, DishForSafety } from "../src/safety/safety.service.js";
import { CommerceError } from "../src/common/errors.js";

const dish = (overrides: Partial<DishForSafety> = {}): DishForSafety => ({
  id: "D0001",
  restaurantId: "R001",
  vegType: "veg",
  jainFriendly: true,
  spiceLevel: 4,
  allergens: [],
  pricePaise: 27200,
  prepMinutes: 18,
  ...overrides
});

const user = (diet: SafetyUser["diet"], allergens: string[] = []): SafetyUser => ({
  id: "00000000-0000-0000-0000-000000000001",
  city: "Bengaluru",
  latitude: null,
  longitude: null,
  diet,
  allergens,
  defaultBudgetPaise: 30000,
  profileVersion: 1
});

describe("SafetyService", () => {
  it("allows veg users to select veg dishes", () => {
    expect(() => validateDiet(user("veg"), dish())).not.toThrow();
  });

  it("rejects nonveg and egg dishes for veg and Jain users", () => {
    expect(() => validateDiet(user("veg"), dish({ vegType: "nonveg" })))
      .toThrow(CommerceError);
    expect(() => validateDiet(user("jain"), dish({ jainFriendly: false })))
      .toThrow(CommerceError);
  });

  it("allows egg dishes only for eggetarian users", () => {
    expect(() => validateDiet(user("eggetarian"), dish({ vegType: "egg" }))).not.toThrow();
    expect(() => validateDiet(user("eggetarian"), dish({ vegType: "nonveg" })))
      .toThrow(CommerceError);
  });

  it("rejects allergen intersections and unions saved/request exclusions", () => {
    const allergic = user("veg", ["peanut"]);
    expect(() => validateAllergens(allergic, dish({ allergens: ["peanut"] })))
      .toThrow(CommerceError);
    expect(effectiveExclusions(allergic, { excludedAllergens: ["tree_nut"] }))
      .toEqual(["peanut", "tree_nut"]);
  });

  it("uses the tighter integer-paise budget", () => {
    expect(effectiveBudget(user("veg"), { maxBudgetPaise: 25000 })).toBe(25000);
  });

  it("rejects invalid quantity values", () => {
    expect(() => validateQuantity(0)).toThrow(CommerceError);
    expect(() => validateQuantity(2.5)).toThrow(CommerceError);
    expect(() => validateQuantity(21)).toThrow(CommerceError);
  });
});
