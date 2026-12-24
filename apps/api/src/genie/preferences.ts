import { z } from "zod";
import { prisma } from "../config/prisma.js";
import type { ToolCall } from "./tool-registry.js";

function rank(values: string[]) {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  // Stable ties preserve most recent selection.
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}
export async function preferences(userId: string) {
  const orders = await prisma.order.findMany({
    where: { userId, status: "DELIVERED" },
    orderBy: { placedAt: "desc" },
    take: 30,
    select: {
      placedAt: true,
      totalPaise: true,
      restaurantId: true,
      restaurantNameSnapshot: true,
      items: {
        select: {
          originalDishId: true,
          dishNameSnapshot: true,
          quantity: true
        }
      }
    }
  });
  const restaurants = await prisma.restaurant.findMany({
    where: { id: { in: orders.map((o) => o.restaurantId) } },
    select: { id: true, cuisine: true }
  });
  const cuisines = new Map(restaurants.map((r) => [r.id, r.cuisine]));
  const ids = orders.flatMap((o) => o.items.map((i) => i.originalDishId));
  const dishes = rank(ids);
  const spend = orders.map((o) => o.totalPaise / 100).sort((a, b) => a - b);
  const last = orders[0];
  return {
    last,
    dishes,
    restaurants: rank(orders.map((o) => o.restaurantId)),
    cuisines: rank(orders.flatMap((o) => cuisines.get(o.restaurantId) ?? [])),
    recentRepeat: ids.find((id) => ids.lastIndexOf(id) !== ids.indexOf(id)),
    frequency30d: orders.filter((o) => o.placedAt.getTime() > Date.now() - 30 * 86400000).length,
    typical: [spend[Math.floor(spend.length * 0.25)], spend[Math.floor(spend.length * 0.75)]] as const
  };
}

export function available(
  restaurant: { id: string; isOpen: boolean; city: string },
  city: string,
  policy: { remaining: number; restaurant?: string | null }
) {
  return (
    restaurant.isOpen &&
    restaurant.city === city &&
    policy.remaining >= 100 &&
    (!policy.restaurant || policy.restaurant === restaurant.id)
  );
}

export async function recall(
  userId: string,
  city: string,
  memory:"usual"|"last"|"previous"|"reorder",
  call: ToolCall,
  policy: { remaining: number; restaurant?: string | null }
) {
  const { last, dishes, frequency30d, typical, cuisines } = await preferences(userId);
  if (!last) return "No delivered orders yet. Which dish do you enjoy?";
  if (memory==="last")
    return (
      "Your last delivery from " +
      last.restaurantNameSnapshot +
      " was " +
      last.items.map((i) => i.quantity + " × " + i.dishNameSnapshot).join(", ") +
      "."
    );
  const previous = memory==="previous";
  const candidate = previous ? last.items[0]?.originalDishId : dishes[0]?.[0];
  if (!candidate || (!previous && dishes[0]![1] < 2))
    return "I haven't seen a repeated dish in your recent deliveries. Which one would you like?";
  const current = await prisma.dish.findUnique({
    where: { id: candidate },
    select: { restaurant: { select: { id: true, isOpen: true, city: true } } }
  });
  const unavailable =
    "That past selection is unavailable or conflicts with your current restrictions or cart. Should I find another dish?";
  if (!current || !available(current.restaurant, city, policy)) return unavailable;
  const menu = await call("get_menu", {
    restaurant_id: current.restaurant.id,
    max_price: Math.floor(policy.remaining / 100)
  });
  const item = z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        pricePaise: z.number(),
        eligibility: z.string()
      })
    )
    .parse(menu.items)
    .find((i) => i.id === candidate && i.eligibility === "eligible" && i.pricePaise <= policy.remaining);
  if (!item) return unavailable;
  if (memory === "reorder") {
    await call("add_to_cart", { dish_id: item.id, quantity: 1 });
    return null;
  }
  return (
    (previous
      ? "Based on your latest delivery"
      : "Inferred from delivered orders · " +
        frequency30d +
        " in the last 30 days · often " +
        cuisines[0]?.[0] +
        " · typically ₹" +
        typical[0] +
        (typical[0] === typical[1] ? "" : "–" + typical[1])) +
    ". A current match is " +
    item.name +
    " (" +
    item.id +
    ") for ₹" +
    item.pricePaise / 100 +
    "."
  );
}
