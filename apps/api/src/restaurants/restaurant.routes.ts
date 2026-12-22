import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticatedUser } from "../common/auth.js";
import { CommerceError } from "../common/errors.js";
import { searchRestaurants } from "./restaurant.service.js";

export async function registerRestaurantRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/restaurants", async (request, reply) => {
    try {
      const user = await authenticatedUser(request);
      const result = await searchRestaurants(user, request.query as Record<string, unknown>);
      return reply.send(result);
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new CommerceError("VALIDATION_ERROR", "Invalid restaurant search filters", 400, {
          issues: error.issues
        });
      }
      throw error;
    }
  });
}
