import { normalizeAllergens } from "@twiggy/shared";
import { CommerceError } from "../common/errors.js";
import type { Diet, VegType } from "../generated/prisma/client.js";

export interface SafetyUser {
  id: string;
  address?: string | null;
  city: string;
  latitude: number | null;
  longitude: number | null;
  diet: Diet;
  allergens: string[];
  defaultBudgetPaise: number;
  profileVersion: number;
  preferredSpiceLevel?: number | null;
  preferredCuisines?: string[];
  dislikedIngredients?: string[];
}

export interface CartConstraints {
  excludedAllergens?: string[];
  maxBudgetPaise?: number;
  maxEtaMinutes?: number;
  diet?: Diet;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
}

export interface DishForSafety {
  id: string;
  restaurantId?: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  pricePaise: number;
  prepMinutes: number;
  restaurant?: {
    isOpen: boolean;
    city: string;
  };
}

export function effectiveDiet(user: SafetyUser, constraints?: CartConstraints): Diet {
  const requested = constraints?.diet;
  if (!requested || requested === user.diet) return user.diet;
  if (user.diet === "jain") return "jain";
  if (user.diet === "veg" && requested === "jain") return "jain";
  if (user.diet === "veg" && requested === "veg") return "veg";
  if (user.diet === "eggetarian" && requested === "nonveg") return "eggetarian";
  if (user.diet === "eggetarian" && (requested === "veg" || requested === "jain")) {
    return requested;
  }
  if (user.diet === "nonveg") return requested;
  throw new CommerceError("DIET_VIOLATION", "Requested diet would weaken saved dietary restrictions");
}

export function validateDiet(user: SafetyUser, dish: DishForSafety, constraints?: CartConstraints): void {
  const effective = effectiveDiet(user, constraints);
  if (effective === "jain" && (!dish.jainFriendly || dish.vegType !== "veg")) {
    throw new CommerceError("DIET_VIOLATION", "Dish does not satisfy the Jain dietary restriction");
  }
  if (effective === "veg" && dish.vegType !== "veg") {
    throw new CommerceError("DIET_VIOLATION", "Dish does not satisfy the vegetarian dietary restriction");
  }
  if (effective === "eggetarian" && dish.vegType === "nonveg") {
    throw new CommerceError("DIET_VIOLATION", "Dish does not satisfy the eggetarian dietary restriction");
  }
  if (effective === "nonveg") return;
}

export function effectiveExclusions(user: SafetyUser, constraints?: CartConstraints): string[] {
  const requestAllergens = constraints?.excludedAllergens
    ? normalizeAllergens(constraints.excludedAllergens)
    : [];
  return [...new Set([...normalizeAllergens(user.allergens), ...requestAllergens])];
}

export function validateAllergens(user: SafetyUser, dish: DishForSafety, constraints?: CartConstraints): void {
  const effective = effectiveExclusions(user, constraints);
  if (effective.length === 0) return;
  if (!Array.isArray(dish.allergens)) {
    throw new CommerceError("ALLERGEN_DATA_UNKNOWN", "Dish allergen information is unavailable", 409);
  }
  const intersecting = [...new Set(dish.allergens)].filter((allergen) =>
    effective.includes(allergen)
  );
  if (intersecting.length > 0) {
    throw new CommerceError(
      "ALLERGEN_VIOLATION",
      "Dish contains an excluded allergen",
      409,
      { allergens: intersecting }
    );
  }
}

export function validateQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new CommerceError(
      "INVALID_QUANTITY",
      "Quantity must be an integer from 1 to 20",
      400,
      { quantity }
    );
  }
}

export function effectiveBudget(user: SafetyUser, constraints?: CartConstraints): number {
  if (constraints?.maxBudgetPaise !== undefined) {
    return Math.min(user.defaultBudgetPaise, constraints.maxBudgetPaise);
  }
  return user.defaultBudgetPaise;
}

export function validateBudget(
  user: SafetyUser,
  prospectiveTotalPaise: number,
  constraints?: CartConstraints
): void {
  const budget = effectiveBudget(user, constraints);
  if (prospectiveTotalPaise > budget) {
    throw new CommerceError(
      "BUDGET_EXCEEDED",
      "Prospective cart total exceeds the effective budget",
      409,
      {
        requestedTotalPaise: prospectiveTotalPaise,
        effectiveBudgetPaise: budget
      }
    );
  }
}
