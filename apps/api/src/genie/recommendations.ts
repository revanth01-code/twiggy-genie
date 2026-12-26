import { candidateSchema, recommendationsSchema, type Recommendations } from "@twiggy/shared";
import { z } from "zod";
import { constraintsSchema } from "../safety/limits.js";
import type { Frame, Limits } from "./query.js";
import type { ToolCall } from "./tool-registry.js";

const events = z.array(z.object({ event: z.string(), data: z.unknown() }));
export function recent(messages: { role: string; structuredEvents: unknown }[]) {
  for (const message of messages) {
    if (message.role !== "ASSISTANT") continue;
    const parsed = events.safeParse(message.structuredEvents);
    if (!parsed.success) return;
    for (const event of parsed.data.reverse()) {
      if (["order_placed", "cart_updated", "order_preview"].includes(event.event)) return;
      if (event.event === "recommendations") {
        const rec = recommendationsSchema.safeParse(event.data);
        if (!rec.success || !constraintsSchema.safeParse(rec.data.constraints).success) return;
        return rec.data;
      }
    }
    // A completed turn without candidates ends the prior topic. Do not
    // revive stale cards after a different question or a failed search.
    return;
  }
}
const item = candidateSchema.pick({ id: true, name: true, pricePaise: true, estimatedEtaMinutes: true });
const restaurant = z.object({ id: z.string(), name: z.string() });
export function candidates(output: Record<string, unknown>, dishId?: string) {
  const restaurants = output.restaurant
    ? [
        {
          ...restaurant.parse(output.restaurant),
          eligibleDishSummaries: z
            .array(item.extend({ eligibility: z.literal("eligible") }))
            .parse(output.items)
            .filter((d) => !dishId || d.id === dishId)
        }
      ]
    : z.array(restaurant.extend({ eligibleDishSummaries: z.array(item) })).parse(output.items);
  const rows = restaurants.flatMap((r) =>
    r.eligibleDishSummaries
      .slice(0, restaurants.length === 1 ? 4 : 1)
      .map((d) => candidateSchema.parse({ ...d, restaurantId: r.id, restaurantName: r.name }))
  );
  return rows.slice(0, 6);
}
export function description(items: Recommendations["items"]) {
  return items
    .map((d) => d.name + " · ₹" + d.pricePaise / 100 + " at " + d.restaurantName + " (" + d.id + ")")
    .join("\n");
}
export function recommendation(
  source: string,
  items: Recommendations["items"],
  args: Record<string, unknown>,
  constraints: Limits
) {
  const { query, cuisine, restaurant_id, sort } = args;
  return recommendationsSchema.parse({
    source,
    items,
    filters: {
      match:args.match,
      query,
      cuisine,
      restaurant_id,
      sort: ["distance", "price", "rating"].includes(String(sort)) ? sort : undefined
    },
    constraints
  });
}

export async function applyLimits(call: ToolCall, limits: Limits) {
  if (!Object.keys(limits).length) return;
  return (await call("set_order_constraints", constraintsSchema.parse(limits))).cart;
}
export function emptyMessage(city: string, frame: Frame, exists: boolean) {
  const label = frame.search?.query ?? frame.search?.cuisine ?? "dishes";
  return !exists
    ? "I found no " + label + " listings in " + city + "’s catalogue. Which other dish should I check?"
    : "No eligible " +
        label +
        " in " +
        city +
        " match your profile, cart and requested limits at open restaurants. Which other option should I check?";
}
