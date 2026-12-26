import { tool } from "ai";
import type { ToolSet } from "ai";
import { z } from "zod";

export type ToolCall = (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;

export function createGenieToolRegistry(call: ToolCall): ToolSet {
  return {
    search_restaurants: tool({
      description: "Search real restaurants and eligible dishes.",
      inputSchema: z.strictObject({
        match: z.enum(["dish","restaurant"]).optional(),
        city: z.string().optional(),
        query: z.string().optional(),
        cuisine: z.string().optional(),
        diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
        max_price: z.number().int().positive().optional(),
        min_rating: z.number().min(0).max(5).optional(),
        max_eta: z.number().int().positive().optional(),
        min_spice_level: z.number().int().min(0).max(5).optional(),
        max_spice_level: z.number().int().min(0).max(5).optional(),
        excluded_allergens: z.array(z.string()).optional(),
        open_only: z.boolean().optional(),
        page: z.number().int().positive().optional(),
        limit: z.number().int().positive().max(50).optional(),
        sort: z.enum(["rating", "distance", "price", "eta", "name"]).optional()
      }),
      execute: async (args) => call("search_restaurants", args)
    }),
    get_menu: tool({
      description: "Retrieve a real restaurant menu by dataset ID.",
      inputSchema: z.strictObject({
        restaurant_id: z.string().regex(/^R\d{3}$/),
        query: z.string().optional(),
        diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
        excluded_allergens: z.array(z.string()).optional(),
        max_price: z.number().int().positive().optional(),
        max_eta: z.number().int().positive().optional(),
        min_spice_level: z.number().int().min(0).max(5).optional(),
        max_spice_level: z.number().int().min(0).max(5).optional(),
        min_rating: z.number().min(0).max(5).optional(),
        page: z.number().int().positive().optional(),
        limit: z.number().int().positive().max(100).optional(),
        include_ineligible: z.boolean().optional()
      }),
      execute: async (args) => call("get_menu", args)
    }),
    add_to_cart: tool({
      description: "Add an eligible dish or increment its quantity.",
      inputSchema: z.strictObject({
        dish_id: z.string().regex(/^D\d{4}$/),
        quantity: z.number().int().min(1).max(20)
      }),
      execute: async (args) => call("add_to_cart", args)
    }),
    update_cart: tool({
      description: "Update the cart by quantity, remove, swap or explicit clear.",
      inputSchema: z.discriminatedUnion("operation", [
        z.strictObject({ operation: z.literal("set_quantity"), dish_id: z.string().regex(/^D\d{4}$/), quantity: z.number().int().min(1).max(20) }),
        z.strictObject({ operation: z.literal("remove"), dish_id: z.string().regex(/^D\d{4}$/) }),
        z.strictObject({ operation: z.literal("swap"), old_dish_id: z.string().regex(/^D\d{4}$/), new_dish_id: z.string().regex(/^D\d{4}$/), quantity: z.number().int().min(1).max(20).optional() }),
        z.strictObject({ operation: z.literal("clear") })
      ]),
      execute: async (args) => call("update_cart", args)
    }),
    view_cart: tool({
      description: "View the authenticated user's authoritative cart.",
      inputSchema: z.strictObject({}),
      execute: async () => call("view_cart", {})
    }),
    set_order_constraints: tool({
      description: "Persist request-specific ordering restrictions.",
      inputSchema: z.strictObject({
        diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
        excluded_allergens: z.array(z.string()).optional(),
        max_total: z.number().int().positive().optional(),
        max_eta: z.number().int().positive().optional(),
        min_spice_level: z.number().int().min(0).max(5).optional(),
        max_spice_level: z.number().int().min(0).max(5).optional()
      }),
      execute: async (args) => call("set_order_constraints", args)
    }),
    preview_order: tool({
      description: "Create an authoritative order preview. This never places an order.",
      inputSchema: z.strictObject({}),
      execute: async (args) => call("preview_order", args)
    }),
    track_order: tool({
      description: "Track an owned order.",
      inputSchema: z.strictObject({ order_id: z.string().uuid() }),
      execute: async (args) => call("track_order", args)
    }),
    cancel_order: tool({
      description: "Cancel an owned cancellable order.",
      inputSchema: z.strictObject({
        order_id: z.string().uuid(),
        reason: z.string().trim().min(1).max(500).optional()
      }),
      execute: async (args) => call("cancel_order", args)
    })
  };
}
