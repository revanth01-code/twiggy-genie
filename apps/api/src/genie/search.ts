import { z } from "zod";
import type { SafetyUser } from "../safety/safety.service.js";
import type { ToolCall } from "./tool-registry.js";
import { prisma } from "../config/prisma.js";
import type { Limits } from "./query.js";

// A diet category is a filter, never a literal dish-name requirement.
export function normalizeSearchSlots(args: Record<string, unknown>) {
  const result = { ...args };
  for (const key of ["query", "cuisine"]) {
    const raw = result[key];
    if (typeof raw !== "string") continue;
    const term = raw.trim().replace(/\s+/g, " ").toLowerCase();
    if (
      !term ||
      term === result.diet ||
      (term === "vegetarian" && ["veg", "jain"].includes(String(result.diet)))
    )
      delete result[key];
    else result[key] = term;
  }
  return Object.fromEntries(
    Object.entries(result).sort(([a], [b]) => a.localeCompare(b)),
  );
}

export async function searchPolicy(user: SafetyUser, r: Limits) {
  const c = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      items: {
        select: { quantity: true, dish: { select: { pricePaise: true } } },
      },
    },
  });
  const remaining =
    Math.min(user.defaultBudgetPaise, c?.maxBudgetPaise ?? Infinity) -
    (c?.items.reduce((s, i) => s + i.quantity * i.dish.pricePaise, 0) ?? 0);

  return {
    restaurant: c?.restaurantId,
    remaining,
    filters: (name: string, args: Record<string, unknown>) => {
      const diets = [user.diet, c?.requestedDiet, r.diet, args.diet];
      const diet = ["jain", "veg", "eggetarian", "nonveg"].find((d) =>
        diets.includes(d),
      );
      const cap = Math.floor(
        Math.min(user.defaultBudgetPaise, c?.maxBudgetPaise ?? Infinity) / 100,
      );
      const result: Record<string, unknown> = {
        ...args,
        diet,
        max_price: Math.min(
          100000,
          cap,
          r.max_total ?? Infinity,
          Number(args.max_price ?? Infinity),
        ),
        excluded_allergens: [
          ...new Set([
            ...user.allergens,
            ...(c?.excludedAllergens ?? []),
            ...(r.excluded_allergens ?? []),
            ...z
              .array(z.string())
              .parse(args.excluded_allergens ?? [])
              .map((a) => a.trim().toLowerCase()),
          ]),
        ].sort(),
      };
      if (name === "search_restaurants")
        Object.assign(result, {
          open_only: true,
          city: user.city,
          limit: args.limit ?? 3,
          page: args.page ?? 1,
          sort: args.sort ?? "rating",
        });
      else result.include_ineligible = false;
      for (const [key, limit] of Object.entries({
        max_eta: Math.min(
          c?.maxEtaMinutes ?? Infinity,
          r.max_eta ?? Infinity,
          Number(args.max_eta ?? Infinity),
        ),
        max_spice_level: Math.min(
          c?.maxSpiceLevel ?? Infinity,
          r.max_spice_level ?? Infinity,
          Number(args.max_spice_level ?? Infinity),
        ),
        min_spice_level: Math.max(
          c?.minSpiceLevel ?? -Infinity,
          r.min_spice_level ?? -Infinity,
          Number(args.min_spice_level ?? -Infinity),
        ),
      }))
        if (Number.isFinite(limit)) result[key] = limit;
      return normalizeSearchSlots(result);
    },
  };
}

export function turnReads(call: ToolCall) {
  const pending = new Map<string, ReturnType<ToolCall>>();
  return (name: string, args: Record<string, unknown>) => {
    if (name !== "get_menu" && name !== "search_restaurants") {
      if (!["track_order", "view_cart"].includes(name)) pending.clear();
      return call(name, args);
    }
    const key = name + JSON.stringify(args);
    const prior = pending.get(key);
    if (prior) return prior;
    const request = call(name, args);
    pending.set(key, request);
    return request;
  };
}

const dish = z.object({
  id: z.string(),
  name: z.string(),
  pricePaise: z.number(),
});
const restaurant = z.object({
  id: z.string(),
  name: z.string(),
  eligibleDishSummaries: z.array(dish),
  distanceKm: z.number(),
  rating: z.number(),
  cuisine: z.string(),
});
export function compact(name: string, result: Record<string, unknown>) {
  if (name === "search_restaurants")
    return {
      items: z
        .array(
          restaurant.extend({ estimatedFastestEligibleEtaMinutes: z.number() }),
        )
        .parse(result.items)
        .map((r) => ({
          ...r,
          eligibleDishSummaries: r.eligibleDishSummaries.slice(0, 1),
        })),
      total: result.total,
    };
  return result;
}
