import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticatedUser } from "../common/auth.js";
import { CommerceError } from "../common/errors.js";
import { getDish, getMenu, getRestaurant, searchDishes } from "./menu.service.js";

export async function registerMenuRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/restaurants/:restaurantId", async (request, reply) => {
    const user = await authenticatedUser(request);
    const { restaurantId } = request.params as { restaurantId: string };
    return reply.send(await getRestaurant(user, restaurantId));
  });

  app.get("/api/restaurants/:restaurantId/menu", async (request, reply) => {
    try {
      const user = await authenticatedUser(request);
      const { restaurantId } = request.params as { restaurantId: string };
      return reply.send(await getMenu(user, restaurantId, request.query as Record<string, unknown>));
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new CommerceError("VALIDATION_ERROR", "Invalid menu filters", 400, { issues: error.issues });
      }
      throw error;
    }
  });

  app.get("/api/dishes", async (request, reply) => {
    try {
      const user = await authenticatedUser(request);
      return reply.send(await searchDishes(user, request.query as Record<string, unknown>));
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new CommerceError("VALIDATION_ERROR", "Invalid dish search filters", 400, { issues: error.issues });
      }
      throw error;
    }
  });

  app.get("/api/dishes/:dishId", async (request, reply) => {
    const user = await authenticatedUser(request);
    const { dishId } = request.params as { dishId: string };
    return reply.send(await getDish(user, dishId));
  });
}
