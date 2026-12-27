import type { FastifyRequest } from "fastify";
import { prisma } from "../config/prisma.js";
import { CommerceError } from "./errors.js";
import type { SafetyUser } from "../safety/safety.service.js";

export async function authenticatedUser(request: FastifyRequest): Promise<SafetyUser> {
  try {
    await request.jwtVerify();
  } catch {
    throw new CommerceError("UNAUTHORIZED", "A valid bearer token is required", 401);
  }
  const subject = (request.user as { sub?: string }).sub;
  if (!subject) {
    throw new CommerceError("UNAUTHORIZED", "Bearer token is missing a subject", 401);
  }
  const user = await prisma.user.findUnique({ where: { id: subject } });
  if (!user) {
    throw new CommerceError("UNAUTHORIZED", "Bearer token references no database user", 401);
  }
  return {
    id: user.id,
    city: user.city,
    address: user.address,
    latitude: user.latitude,
    longitude: user.longitude,
    diet: user.diet,
    allergens: user.allergens,
    defaultBudgetPaise: user.defaultBudgetPaise,
    preferredSpiceLevel:user.preferredSpiceLevel,
    preferredCuisines:user.preferredCuisines,
    dislikedIngredients:user.dislikedIngredients,
    profileVersion: user.profileVersion
  };
}
