import { z } from "zod";
import type { SafetyUser } from "../safety/safety.service.js";
import type { ToolCall } from "./tool-registry.js";
import { prisma } from "../config/prisma.js";
import { restrictions } from "./intent.js";

export async function searchPolicy(user: SafetyUser, message: string) {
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
  const r = restrictions(message);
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
      for (const key of ["query", "cuisine"])
        if (typeof result[key] === "string")
          result[key] = result[key].trim().replace(/\s+/g, " ").toLowerCase();
      return Object.fromEntries(
        Object.entries(result).sort(([a], [b]) => a.localeCompare(b)),
      );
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
});
export function suggestions(items: unknown) {
  return z
    .array(restaurant)
    .parse(items)
    .flatMap((r) =>
      r.eligibleDishSummaries
        .slice(0, 1)
        .map(
          (d) =>
            d.name +
            " · ₹" +
            d.pricePaise / 100 +
            " at " +
            r.name +
            " (" +
            d.id +
            ")",
        ),
    )
    .slice(0, 3)
    .join("\n");
}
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
          eligibleDishSummaries: r.eligibleDishSummaries.slice(0, 3),
        })),
      total: result.total,
    };
  return result;
}
