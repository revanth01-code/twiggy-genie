import { z } from "zod";
import { ALLOWED_DIETS, normalizeAllergens } from "@twiggy/shared";
import { CommerceError } from "../common/errors.js";
import { prisma } from "../config/prisma.js";
import {
  effectiveBudget,
  effectiveDiet,
  type CartConstraints,
  type SafetyUser,
} from "./safety.service.js";

export const constraintsSchema = z
  .object({
    excluded_allergens: z.array(z.string()).optional(),
    max_total: z.number().int().positive().max(10000000).optional(),
    max_eta: z.number().int().positive().optional(),
    diet: z.enum(ALLOWED_DIETS).optional(),
    min_spice_level: z.number().int().min(0).max(5).optional(),
    max_spice_level: z.number().int().min(0).max(5).optional(),
  })
  .strict();

export function constraintsFromCart(cart: {
  excludedAllergens: string[];
  requestedDiet: NonNullable<CartConstraints["diet"]> | null;
  maxBudgetPaise: number | null;
  maxEtaMinutes: number | null;
  minSpiceLevel: number | null;
  maxSpiceLevel: number | null;
}, user: Pick<SafetyUser,"diet">): CartConstraints {
  // A persisted cart diet predates the current request. A stricter saved
  // profile must supersede it, while a stricter cart limit still applies.
  const diet = cart.requestedDiet && intersect({diet:cart.requestedDiet},{diet:user.diet}).diet;
  return {
    excludedAllergens: cart.excludedAllergens,
    ...(diet ? {diet} : {}),
    ...(cart.maxBudgetPaise !== null
      ? { maxBudgetPaise: cart.maxBudgetPaise }
      : {}),
    ...(cart.maxEtaMinutes !== null
      ? { maxEtaMinutes: cart.maxEtaMinutes }
      : {}),
    ...(cart.minSpiceLevel !== null
      ? { minSpiceLevel: cart.minSpiceLevel }
      : {}),
    ...(cart.maxSpiceLevel !== null
      ? { maxSpiceLevel: cart.maxSpiceLevel }
      : {}),
  };
}

type Limits = z.infer<typeof constraintsSchema>;
export function intersect(a: Limits, b: Limits): Limits {
  const combined: Limits = { ...a, ...b };
  const diet = (["jain", "veg", "eggetarian", "nonveg"] as const).find(
    (d) => a.diet === d || b.diet === d,
  );
  if (diet) combined.diet = diet;
  if (a.excluded_allergens || b.excluded_allergens)
    combined.excluded_allergens = [
      ...new Set([
        ...(a.excluded_allergens ?? []),
        ...(b.excluded_allergens ?? []),
      ]),
    ];
  for (const key of [
    "max_total",
    "max_eta",
    "max_spice_level",
    "min_spice_level",
  ] as const) {
    if (a[key] != null && b[key] != null)
      combined[key] = (key === "min_spice_level" ? Math.max : Math.min)(
        a[key],
        b[key],
      );
  }
  return combined;
}

export function tighten(
  active: CartConstraints,
  request: Limits,
): CartConstraints {
  const merged = intersect(
    {
      ...(active.diet && { diet: active.diet }),
      ...(active.excludedAllergens && {
        excluded_allergens: active.excludedAllergens,
      }),
      ...(active.maxBudgetPaise != null && {
        max_total: active.maxBudgetPaise / 100,
      }),
      ...(active.maxEtaMinutes != null && { max_eta: active.maxEtaMinutes }),
      ...(active.minSpiceLevel != null && {
        min_spice_level: active.minSpiceLevel,
      }),
      ...(active.maxSpiceLevel != null && {
        max_spice_level: active.maxSpiceLevel,
      }),
    },
    Object.fromEntries(
      Object.entries(request).filter(([, v]) => v !== undefined),
    ),
  );
  if ((merged.min_spice_level ?? 0) > (merged.max_spice_level ?? 5)) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      "Minimum spice exceeds maximum spice",
    );
  }
  let excludedAllergens;
  try {
    excludedAllergens = normalizeAllergens(merged.excluded_allergens ?? []);
  } catch {
    throw new CommerceError(
      "VALIDATION_ERROR",
      "Unsupported allergen. Clarify the exclusion before continuing.",
    );
  }
  return {
    excludedAllergens,
    diet: merged.diet,
    maxBudgetPaise: merged.max_total ? merged.max_total * 100 : undefined,
    maxEtaMinutes: merged.max_eta,
    minSpiceLevel: merged.min_spice_level,
    maxSpiceLevel: merged.max_spice_level,
  };
}

export async function catalogueLimits(
  user: SafetyUser,
  filters: Omit<Limits, "excluded_allergens"> & {
    excluded_allergens?: string;
    max_price?: number;
  },
  active?: CartConstraints,
) {
  const cart = active
    ? null
    : await prisma.cart.findUnique({ where: { userId: user.id } });
  const limits = tighten(active ?? (cart ? constraintsFromCart(cart,user) : {}), {
    diet: filters.diet,
    excluded_allergens: filters.excluded_allergens
      ? filters.excluded_allergens.split(",")
      : [],
    max_total: filters.max_price,
    max_eta: filters.max_eta,
    min_spice_level: filters.min_spice_level,
    max_spice_level: filters.max_spice_level,
  });
  return {
    ...limits,
    diet: effectiveDiet(user, limits),
    maxBudgetPaise: effectiveBudget(user, limits),
  };
}
