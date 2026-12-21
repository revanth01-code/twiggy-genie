import { describe, expect, it } from "vitest";
import { evalTokenRequestSchema } from "../src/schemas/eval.js";
import { normalizeAllergens, normalizeCity } from "../src/schemas/profile.js";

describe("evalTokenRequestSchema", () => {
  it("accepts the documented eval token request", () => {
    expect(evalTokenRequestSchema.parse({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500
    })).toEqual({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500
    });
  });

  it("rejects unsupported diets", () => {
    expect(() => evalTokenRequestSchema.parse({
      diet: "vegan",
      allergens: [],
      city: "Bengaluru",
      budget: 500
    })).toThrow();
  });

  it("normalizes city and allergen aliases", () => {
    expect(normalizeCity("bengaluru")).toBe("Bengaluru");
    expect(normalizeAllergens(["peanuts", "tree nuts", "milk", "eggs"]))
      .toEqual(["peanut", "tree_nut", "dairy", "egg"]);
  });

  it("rejects unsupported allergens", () => {
    expect(() => normalizeAllergens(["sesame"])).toThrow("Unsupported allergen");
  });
});
