import {
  ALLOWED_DIETS,
  CANONICAL_ALLERGENS,
  SUPPORTED_CITIES,
} from "@twiggy/shared";
import { z } from "zod";
import { CommerceError } from "./common/errors.js";
import { prisma } from "./config/prisma.js";
import type { User } from "./generated/prisma/client.js";

const labels = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z][A-Za-z -]*$/),
  )
  .max(10);
export const preferences = z.strictObject({
  city: z.enum(SUPPORTED_CITIES),
  diet: z.enum(ALLOWED_DIETS),
  allergens: z.array(z.enum(CANONICAL_ALLERGENS)).max(7),
  budget: z.number().int().positive().max(10000000),
  preferred_spice_level: z.number().int().min(0).max(5).nullable(),
  preferred_cuisines: labels,
  disliked_ingredients: labels,
  version: z.number().int().positive(),
});
export const preferencePatch = preferences.omit({ version: true }).partial();
export const resetTastes = {
  preferred_spice_level: null,
  preferred_cuisines: [],
  disliked_ingredients: [],
};
type Patch = z.infer<typeof preferencePatch>;
type Profile = Pick<
  User,
  | "id"
  | "profileVersion"
  | "allergens"
  | "diet"
  | "city"
  | "defaultBudgetPaise"
  | "preferredSpiceLevel"
  | "preferredCuisines"
  | "dislikedIngredients"
  | "address"
  | "latitude"
  | "longitude"
  | "name"
>;
export function projection(u: Profile) {
  return preferences.parse({
    city: u.city,
    diet: u.diet,
    allergens: u.allergens,
    budget: u.defaultBudgetPaise / 100,
    preferred_spice_level: u.preferredSpiceLevel,
    preferred_cuisines: u.preferredCuisines,
    disliked_ingredients: u.dislikedIngredients,
    version: u.profileVersion,
  });
}
export async function readPreferences(id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user)
    throw new CommerceError("UNAUTHORIZED", "Account unavailable", 401);
  return projection(user);
}

export function checkChange(current: Pick<Profile, "diet">, patch: Patch) {
  if (!Object.values(patch).some((v) => v !== undefined))
    throw new CommerceError(
      "VALIDATION_ERROR",
      "Specify a preference to change",
    );
  const rank = ["nonveg", "eggetarian", "veg", "jain"];
  if (patch.diet && rank.indexOf(patch.diet) < rank.indexOf(current.diet))
    throw new CommerceError(
      "DIET_VIOLATION",
      "Cannot weaken saved dietary restrictions",
      409,
    );
}

type Personal = Partial<
  Pick<Profile, "address" | "latitude" | "longitude" | "name">
>;
export async function savePreferences(
  id: string,
  expectedVersion: number | undefined,
  patch: Patch,
  personal: Personal = {},
) {
  const current = await prisma.user.findUnique({ where: { id } });
  if (!current)
    throw new CommerceError("UNAUTHORIZED", "Account unavailable", 401);
  const version = expectedVersion ?? current.profileVersion;
  if (current.profileVersion !== version)
    throw new CommerceError(
      "PROFILE_CHANGED",
      "Preferences changed. Review the current profile.",
      409,
    );
  const changes = preferencePatch.parse(patch);
  if (
    Object.values(changes).some((v) => v !== undefined) ||
    !Object.values(personal).some((v) => v !== undefined)
  )
    checkChange(current, changes);
  const moved = changes.city !== undefined && changes.city !== current.city;
  const data = {
    name: personal.name,
    address: personal.address,
    latitude: personal.latitude ?? (moved ? null : undefined),
    longitude: personal.longitude ?? (moved ? null : undefined),
    city: changes.city,
    diet: changes.diet,
    allergens: changes.allergens
      ? [...new Set([...current.allergens, ...changes.allergens])]
      : undefined,
    defaultBudgetPaise:
      changes.budget === undefined ? undefined : changes.budget * 100,
    preferredSpiceLevel: changes.preferred_spice_level,
    preferredCuisines: changes.preferred_cuisines && [
      ...new Set(changes.preferred_cuisines),
    ],
    dislikedIngredients: changes.disliked_ingredients && [
      ...new Set(changes.disliked_ingredients.map((s) => s.toLowerCase())),
    ],
  };
  const changed = Object.entries(data).some(
    ([k, v]) =>
      v !== undefined &&
      JSON.stringify(v) !== JSON.stringify(current[k as keyof Profile]),
  );
  if (!changed) return current;
  // Compare and increment in one statement. A concurrent update cannot drop an allergy.
  try {
    return await prisma.user.update({
      where: { id, profileVersion: version },
      data: { ...data, profileVersion: { increment: 1 } },
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2025")
      throw new CommerceError(
        "PROFILE_CHANGED",
        "Preferences changed. Review the current profile.",
        409,
      );
    throw error;
  }
}
