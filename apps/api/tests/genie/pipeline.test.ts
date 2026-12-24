import { normalizeSearchSlots } from "../../src/genie/search.js";
import { expect, it, describe } from "vitest";
import { interpret } from "../../src/genie/query.js";
import { recent } from "../../src/genie/recommendations.js";
import { isPureApproval, type Recommendations } from "@twiggy/shared";
const vada = {
  id: "D1431",
  restaurantId: "R058",
  restaurantName: "Dosa Darbar 58",
  pricePaise: 27200,
  estimatedEtaMinutes: 22,
  name: "Medu Vada"
};
const previous: Recommendations = {
  source: "turn",
  items: [vada],
  filters: { cuisine: "South Indian" },
  constraints: { max_total: 350, max_eta: 28, excluded_allergens: ["soy"] }
};
describe("phrase linking", () => {
  it.each([
    "Chinese food within 30 minutes",
    "Find me Chinese in 30 mins",
    "CHINESE   cuisine delivered in 30 minutes",
    "Chinese under 30 minutes"
  ])("recognizes %s", (s) => {
    expect(interpret(s)).toMatchObject({
      route: "search",
      search: { cuisine: "Chinese" },
      constraints: { max_eta: 30 }
    });
  });
  it.each(["manchuryan", "manchurain", "manchurians"])("links %s", (s) => {
    expect(interpret(s).search?.query).toBe("Manchurian");
  });
  it.each(["tiffins", "breakfast without peanuts", "tiffin centres near me", "nashta dikhao", "नाश्ता"])(
    "recognizes %s",
    (s) => {
      expect(interpret(s).search?.cuisine).toBe("South Indian");
    }
  );
  it("recognizes compounds and explicit scopes", () => {
    expect(interpret("North Indian under Rs 500", previous)).toMatchObject({
      search: { cuisine: "North Indian" },
      constraints: { max_total: 500 }
    });
    expect(interpret("Spicy Jain food", previous).constraints).toEqual({ diet: "jain", min_spice_level: 3 });
    expect(interpret("Nearby vegetarian restaurants").search).toEqual({ sort: "distance" });
    expect(interpret("Breakfast without peanuts").constraints).toEqual({ excluded_allergens: ["peanut"] });
    expect(interpret("Find me masala dosas below ₹४००").constraints.max_total).toBe(400);
    expect(interpret("Tiffin Hub 10").search).toEqual({ restaurant_id: "R010" });
    expect(interpret("10").constraints).toEqual({});
    expect(interpret("Show me the noodles or something lighter with a similar texture").route).toBe("model");
  });
  it("separates display fields and IDs", () => {
    const p = interpret("Medu Vada · Rs 272 at Dosa Darbar 58 (D1431)");
    expect(p).toMatchObject({ intent: "add", route: "select", dishId: "D1431", constraints: {} });
    expect(p.quantity).toBeUndefined();
    expect(interpret("Medu Vada · ₹272 at Dosa Darbar 58 (D2107)").route).toBe("clarify");
    expect(interpret("Show D1431").intent).toBe("read");
    expect(interpret("add 2 D1431").quantity).toBe(2);
  });
});
describe("conversation scope", () => {
  it.each([
    "lets go with vada",
    "Let's go with that",
    "I’ll take the vada",
    "the first one",
    "that dish",
    "the vada",
    "Add the cheapest one"
  ])("links %s", (s) => {
    expect(interpret(s, previous)).toMatchObject({
      dishId: vada.id,
      reference: "turn",
      explicitAction: true,
      constraints: previous.constraints
    });
  });
  it("clarifies competing choices, rejects spoofed cards and retains hard filters", () => {
    const multiple = { ...previous, items: [vada, { ...vada, id: "D0226" }] };
    expect(interpret("lets go with vada", multiple).route).toBe("clarify");
    expect(interpret("Add the cheapest one", multiple).route).toBe("clarify");
    expect(interpret("second one", multiple).dishId).toBe("D0226");
    expect(interpret("Select D1431", previous, { source: "wrong", dishId: "D1431" }).route).toBe("clarify");
    expect(interpret("something less spicy", previous)).toMatchObject({
      search: previous.filters,
      constraints: { ...previous.constraints, max_spice_level: 2 }
    });
    expect(interpret("make it two").quantity).toBe(2);
    expect(
      recent([{ role: "USER", structuredEvents: [{ event: "recommendations", data: previous }] }])
    ).toBeUndefined();
  });
  it.each([
    "don't add that",
    "no peenuts",
    "order dosa within 3O mins",
    "order confrm kar do",
    "order no nuts",
    "add the vada without peanuts and milk"
  ])("never authorizes %s", (s) => {
    expect(interpret(s, previous).route).toBe("clarify");
    expect(isPureApproval(s)).toBe(false);
  });
});

it("keeps the enforced diet while removing a misplaced category from dish query", () => {
  expect(normalizeSearchSlots({ query: " Vegetarian ", diet: "veg", max_eta: 25 })).toEqual({
    diet: "veg",
    max_eta: 25
  });
  expect(normalizeSearchSlots({ query: "Veg Thali", diet: "veg" }).query).toBe("veg thali");
});

it("links a combined request with a currency suffix",()=>{
  expect(interpret("Find spicy vegetarian food under 300 rupees")).toMatchObject({
    route:"search", constraints:{max_total:300,min_spice_level:3,diet:"veg"}
  });
});
