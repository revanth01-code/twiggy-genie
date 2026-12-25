import { describe, expect, it } from "vitest";
import { interpret } from "../../src/genie/query.js";
import { recent } from "../../src/genie/recommendations.js";
import { isPureApproval, type Recommendations } from "@twiggy/shared";

function state(text: string, prior?: Recommendations): Recommendations {
  const frame = interpret(text, prior);
  return {
    source: "previous",
    items: [],
    filters: frame.search ?? {},
    constraints: frame.constraints,
    pending: frame.pending,
    servings: frame.quantity
  };
}
describe("typed discovery turns", () => {
  it("fills a missing ETA, replaces a temporary price ceiling and preserves exclusions", () => {
    const pending = state("South Indain foood no soy under ₹390 within");
    expect(pending.pending).toBe("eta");
    const answered = state("३५", pending);
    expect(interpret("for 650?", answered)).toMatchObject({
      route: "search",
      intent: "read",
      search: { cuisine: "South Indian" },
      constraints: { max_total: 650, max_eta: 35, excluded_allergens: ["soy"] }
    });
  });
  it("keeps portions separate from money", () => {
    const pending = state("Chinese under 550 for");
    expect(interpret("3", pending)).toMatchObject({
      quantity: 3,
      constraints: { max_total: 550 }
    });
    expect(interpret("950", pending).route).toBe("clarify");
    expect(interpret("45").route).toBe("clarify");
  });
  it("replaces a topic without reusing unrelated slots", () => {
    const earlier = state("Chinese within 28 minutes");
    const next = state("kuch meetha dikha do 480 ke ander", earlier);
    expect(next.filters.cuisine).toBe("Desserts");
    expect(next.constraints).toEqual({ max_total: 480 });
    expect(interpret("not Chinese, South Indian", earlier).search?.cuisine).toBe("South Indian");
  });
  it.each(["I’m craving something nice", "I'd like something tasty", "suggest anything good"])(
    "open discovery %s",
    (text) => {
      expect(interpret(text)).toMatchObject({
        route: "search",
        intent: "read",
        search: {}
      });
    }
  );
  it("does not weaken protected words or consent", () => {
    for (const text of ["don't order sweets", "no peanots", "vegan desserts", "not veg", "₹300 minutes"]) {
      expect(interpret(text, state("Chinese under")).route).toBe("clarify");
      expect(isPureApproval(text)).toBe(false);
    }
    expect(interpret("ovo vegetarian food").constraints.diet).toBe("eggetarian");
  });
  it("does not revive older recommendations", () => {
    expect(
      recent([
        { role: "ASSISTANT", structuredEvents: [] },
        {
          role: "ASSISTANT",
          structuredEvents: [{ event: "recommendations", data: state("Chinese") }]
        }
      ])
    ).toBeUndefined();
  });
});

it("carries temporary limits into complex model refinements only", () => {
  const previous = state("Chinese under 345 without peanuts");
  const refinement = interpret("Can you compare those options by their ratings?", previous);
  expect(refinement).toMatchObject({
    route: "model",
    reference: "previous",
    constraints: { max_total: 345, excluded_allergens: ["peanut"] }
  });
  expect(
    interpret("Can you list the most popular dessert shops in town?", previous).reference
  ).toBeUndefined();
});
