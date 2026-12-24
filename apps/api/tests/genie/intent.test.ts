import { restrictions } from "../../src/genie/query.js";
import { describe, expect, it } from "vitest";
import { turnIntent, selectTools } from "../../src/genie/intent.js";
import { createGenieToolRegistry } from "../../src/genie/tool-registry.js";
import { isPureApproval, orderSchema } from "../../src/genie/confirmation-controller.js";

const registry = createGenieToolRegistry(async () => ({ success: true }));
describe("Server-controlled turn permissions", () => {
  it.each(["What should I order?", "Show a menu", "Please recommend a dosa", "Do not order anything"])(
    "keeps %s read-only", message => {
      expect(Object.keys(selectTools(registry, turnIntent(message), false)).sort())
        .toEqual(["get_menu", "search_restaurants", "track_order", "view_cart"]);
    });
  it("limits edits to update_cart", () => {
    expect(Object.keys(selectTools(registry, turnIntent("Yes, but make it two"), false))).toEqual(["update_cart"]);
    expect(isPureApproval("Yes, but make it two")).toBe(false);
    expect(isPureApproval("Yes, place the order.")).toBe(true);
  });
  it("keeps challenge and placement tools outside model control", () => {
    for (const message of ["Order now", "Order", "Replace", "Clear cart", "Preview", "Cancel order", "Make it two"]) {
      const tools = selectTools(registry, turnIntent(message), false);
      expect(tools.place_order).toBeUndefined();
      expect(tools.preview_order).toBeUndefined();
    }
  });
  it("maps explicit restrictions to commerce arguments", () => {
    expect(restrictions("spicy vegetarian no peanuts under Rs 600 within 30 minutes")).toEqual({
      min_spice_level: 3, diet: "veg", excluded_allergens: ["peanut"], max_total: 600, max_eta: 30
    });
  });
  it("projects only public order fields", () => {
    const order = { id: "00000000-0000-4000-8000-000000000001", status: "PLACED", totalPaise: 100 };
    expect(orderSchema.parse({ ...order, confirmationId: "private", userId: "private" })).toEqual(order);
  });
});
