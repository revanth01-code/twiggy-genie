import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SafetyUser } from "../safety/safety.service.js";
import { searchRestaurants } from "../restaurants/restaurant.service.js";
import { getMenu } from "../menus/menu.service.js";
import { addCartItem, clearCart, getCart, removeCartItem, setCartConstraints, swapCartItem, updateCartItem } from "../cart/cart.service.js";
import { cancelOrder, getOrder, placeOrder, previewOrder } from "../orders/order.service.js";
import { mapMcpError, mcpSuccess } from "./error-mapper.js";

export function createMcpServer(user: SafetyUser): McpServer {
  const server = new McpServer({ name: "twiggy-genie", version: "0.1.0" });

  server.registerTool("search_restaurants", {
    title: "Search restaurants",
    description: "Search actual restaurants and eligible dishes using the authenticated profile.",
    inputSchema: {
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
    }
  }, async (args) => {
    try {
      const result = await searchRestaurants(user, {
        ...args,
        excluded_allergens: args.excluded_allergens?.join(","),
        open_only: args.open_only === undefined ? undefined : String(args.open_only)
      });
      return mcpSuccess({ success: true, ...result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("get_menu", {
    title: "Get restaurant menu",
    description: "Retrieve an actual restaurant menu by dataset restaurant ID.",
    inputSchema: {
      restaurant_id: z.string().regex(/^R\d{3}$/),
      query: z.string().optional(),
      diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
      excluded_allergens: z.array(z.string()).optional(),
      max_price: z.number().int().positive().optional(),
      max_eta: z.number().int().positive().optional(),
      min_spice_level: z.number().int().min(0).max(5).optional(),
      max_spice_level: z.number().int().min(0).max(5).optional(),
      min_rating: z.number().min(0).max(5).optional(),
      include_ineligible: z.boolean().optional()
    }
  }, async (args) => {
    try {
      const result = await getMenu(user, args.restaurant_id, {
        query: args.query,
        diet: args.diet,
        excluded_allergens: args.excluded_allergens?.join(","),
        max_price: args.max_price,
        max_eta: args.max_eta,
        min_spice_level: args.min_spice_level,
        max_spice_level: args.max_spice_level,
        min_rating: args.min_rating,
        include_ineligible: args.include_ineligible ? "true" : undefined
      });
      return mcpSuccess({ success: true, ...result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("add_to_cart", {
    title: "Add dish to cart",
    description: "Add an actual eligible dish or increment its quantity.",
    inputSchema: {
      dish_id: z.string().regex(/^D\d{4}$/),
      quantity: z.number().int().min(1).max(20)
    }
  }, async (args) => {
    try {
      const result = await addCartItem(user, args.dish_id, args.quantity);
      return mcpSuccess({ success: true, cart: result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("view_cart", {
    title: "View authenticated cart",
    description: "View the current authenticated user's cart.",
    inputSchema: {}
  }, async () => {
    try {
      const result = await getCart(user);
      return mcpSuccess({ success: true, cart: result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("preview_order", {
    title: "Preview order",
    description: "Create an expiring confirmation-bound order preview without placing an order.",
    inputSchema: {
      high_value_challenge_id: z.string().optional()
    }
  }, async (args) => {
    try {
      const result = await previewOrder(user, args.high_value_challenge_id
        ? { high_value_challenge_id: args.high_value_challenge_id }
        : {});
      return mcpSuccess({ success: true, preview: result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("place_order", {
    title: "Place order",
    description: "Place an order only with a valid preview-issued confirmation ID.",
    inputSchema: {
      confirmation_id: z.string().min(32).max(256)
    }
  }, async (args) => {
    try {
      const result = await placeOrder(user, { confirmation_id: args.confirmation_id });
      if ("high_value_confirmation_required" in result) {
        return mcpSuccess({ success: true, highValue: result });
      }
      return mcpSuccess({ success: true, order: result.order, replayed: result.replayed });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("track_order", {
    title: "Track order",
    description: "Track an order owned by the authenticated user.",
    inputSchema: {
      order_id: z.string().uuid()
    }
  }, async (args) => {
    try {
      const result = await getOrder(user, args.order_id);
      return mcpSuccess({ success: true, order: result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("cancel_order", {
    title: "Cancel order",
    description: "Cancel an owned order when its current status permits cancellation.",
    inputSchema: {
      order_id: z.string().uuid(),
      reason: z.string().trim().min(1).max(500).optional()
    }
  }, async (args) => {
    try {
      const result = await cancelOrder(user, args.order_id, args.reason ? { reason: args.reason } : {});
      return mcpSuccess({ success: true, order: result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  const updateCartSchema = z.discriminatedUnion("operation", [
    z.object({ operation: z.literal("set_quantity"), dish_id: z.string().regex(/^D\d{4}$/), quantity: z.number().int().min(1).max(20) }).strict(),
    z.object({ operation: z.literal("remove"), dish_id: z.string().regex(/^D\d{4}$/) }).strict(),
    z.object({ operation: z.literal("swap"), old_dish_id: z.string().regex(/^D\d{4}$/), new_dish_id: z.string().regex(/^D\d{4}$/), quantity: z.number().int().min(1).max(20).optional() }).strict(),
    z.object({ operation: z.literal("clear") }).strict()
  ]);
  server.registerTool("update_cart", {
    title: "Update cart",
    description: "Set a quantity, remove an item, atomically swap a dish, or explicitly clear the cart.",
    inputSchema: {
      operation: z.enum(["set_quantity", "remove", "swap", "clear"]),
      dish_id: z.string().regex(/^D\d{4}$/).optional(),
      quantity: z.number().int().min(1).max(20).optional(),
      old_dish_id: z.string().regex(/^D\d{4}$/).optional(),
      new_dish_id: z.string().regex(/^D\d{4}$/).optional()
    }
  }, async (args) => {
    try {
      const validated = updateCartSchema.safeParse(args);
      if (!validated.success) {
        throw validated.error;
      }
      let result;
      if (validated.data.operation === "set_quantity") result = await updateCartItem(user, validated.data.dish_id, validated.data.quantity);
      else if (validated.data.operation === "remove") result = await removeCartItem(user, validated.data.dish_id);
      else if (validated.data.operation === "swap") result = await swapCartItem(user, validated.data.old_dish_id, validated.data.new_dish_id, validated.data.quantity);
      else result = await clearCart(user);
      return mcpSuccess({ success: true, cart: result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  server.registerTool("set_order_constraints", {
    title: "Set order constraints",
    description: "Persist request-specific diet, allergen, budget, ETA and spice constraints.",
    inputSchema: {
      diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
      excluded_allergens: z.array(z.string()).optional(),
      max_total: z.number().int().positive().optional(),
      max_eta: z.number().int().positive().optional(),
      min_spice_level: z.number().int().min(0).max(5).optional(),
      max_spice_level: z.number().int().min(0).max(5).optional()
    }
  }, async (args) => {
    try {
      const result = await setCartConstraints(user, args);
      return mcpSuccess({ success: true, cart: result });
    } catch (error) {
      return mapMcpError(error);
    }
  });

  if (process.env.NODE_ENV !== "production") {
    server.registerTool("ping_twiggy", {
      title: "Ping Twiggy",
      description: "Development-only authenticated connectivity check.",
      inputSchema: { message: z.string().optional() }
    }, async (args) => mcpSuccess({
      success: true,
      message: args.message ?? "pong",
      userId: user.id
    }));
  }

  return server;
}
