import type { SafetyUser } from "../safety/safety.service.js";
import { prisma } from "../config/prisma.js";
import { CommerceError } from "../common/errors.js";

export async function loadMcpUser(subject: string): Promise<SafetyUser> {
  const user = await prisma.user.findUnique({ where: { id: subject }, select: {id:true, city:true, address:true, latitude:true, longitude:true, diet:true, allergens:true, defaultBudgetPaise:true, profileVersion:true} });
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
    profileVersion: user.profileVersion
  };
}
