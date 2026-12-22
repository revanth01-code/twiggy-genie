import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticatedUser } from "../common/auth.js";
import { CommerceError } from "../common/errors.js";
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  setCartConstraints,
  swapCartItem,
  updateCartItem
} from "./cart.service.js";

const addSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().positive()
}).strict();

const quantitySchema = z.object({
  quantity: z.number()
}).strict();

const swapSchema = z.object({
  old_dish_id: z.string().min(1),
  new_dish_id: z.string().min(1),
  quantity: z.number().int().positive().optional()
}).strict();

export async function registerCartRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/cart", async (request) => getCart(await authenticatedUser(request)));

  app.post("/api/cart/items", async (request) => {
    const parsed = addSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new CommerceError("VALIDATION_ERROR", "Invalid cart item input", 400, { issues: parsed.error.issues });
    }
    return addCartItem(await authenticatedUser(request), parsed.data.dish_id, parsed.data.quantity);
  });

  app.patch("/api/cart/items/:dishId", async (request) => {
    const parsed = quantitySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new CommerceError("VALIDATION_ERROR", "Invalid quantity input", 400, { issues: parsed.error.issues });
    }
    const { dishId } = request.params as { dishId: string };
    return updateCartItem(await authenticatedUser(request), dishId, parsed.data.quantity);
  });

  app.delete("/api/cart/items/:dishId", async (request) => {
    const { dishId } = request.params as { dishId: string };
    return removeCartItem(await authenticatedUser(request), dishId);
  });

  app.delete("/api/cart", async (request) => clearCart(await authenticatedUser(request)));

  app.post("/api/cart/swap", async (request) => {
    const parsed = swapSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new CommerceError("VALIDATION_ERROR", "Invalid swap input", 400, { issues: parsed.error.issues });
    }
    return swapCartItem(
      await authenticatedUser(request),
      parsed.data.old_dish_id,
      parsed.data.new_dish_id,
      parsed.data.quantity
    );
  });

  app.patch("/api/cart/constraints", async (request) => {
    return setCartConstraints(await authenticatedUser(request), request.body);
  });
}
