import { describe, expect, it } from "vitest";
import { createGenieToolRegistry } from "../../src/genie/tool-registry.js";


describe("Genie MCP allowlist", () => {
  it("exposes the allowed commerce tools but never place_order", () => {
    const tools = createGenieToolRegistry(async () => ({ success: true }));
    expect(Object.keys(tools)).toEqual([
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "update_cart",
      "view_cart",
      "set_order_constraints",
      "preview_order",
      "track_order",
      "cancel_order"
    ]);
    expect(Object.keys(tools)).not.toContain("place_order");
  });
});
