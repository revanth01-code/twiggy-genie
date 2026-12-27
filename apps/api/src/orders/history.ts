import { z } from "zod";
import { prisma } from "../config/prisma.js";
import type { SafetyUser } from "../safety/safety.service.js";

export const historyQuery = z.strictObject({
  status: z
    .enum([
      "DELIVERED",
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "CANCELLED",
      "ALL",
    ])
    .optional(),
  compare: z.boolean().optional(),
  order_id: z.string().uuid().optional(),
  dish: z.string().trim().min(1).max(80).optional(),
  cuisine: z.string().trim().min(1).max(60).optional(),
  date: z.string().date().optional(),
  days_ago: z.number().int().min(0).max(3650).optional(),
  limit: z.number().int().min(1).max(5).optional(),
});

export function indiaDay(now: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

// Keep the authenticated subject outside the model-controlled filter.
export async function pastMeals(
  user: Pick<SafetyUser, "id">,
  input: unknown,
  now = new Date(),
) {
  const q = historyQuery
    .refine((v) => !v.date || v.days_ago === undefined)
    .parse(input);
  const date =
    q.date ??
    (q.days_ago === undefined
      ? undefined
      : indiaDay(new Date(now.getTime() - q.days_ago * 86400000)));
  const start = date ? new Date(date + "T00:00:00+05:30") : undefined;
  const branches = q.cuisine
    ? await prisma.restaurant.findMany({
        where: { cuisine: { equals: q.cuisine, mode: "insensitive" } },
        select: { id: true },
      })
    : undefined;
  const rows = await prisma.order.findMany({
    where: {
      userId: user.id,
      id: q.order_id,
      status: q.status === "ALL" ? undefined : (q.status ?? "DELIVERED"),
      placedAt: start
        ? { gte: start, lt: new Date(start.getTime() + 86400000) }
        : undefined,
      restaurantId: branches ? { in: branches.map((b) => b.id) } : undefined,
      items: q.dish
        ? {
            some: {
              dishNameSnapshot: {
                contains: q.dish.replace(/[\\%_]/g, "\\$&"),
                mode: "insensitive",
              },
            },
          }
        : undefined,
    },
    orderBy: [{ placedAt: "desc" }, { id: "desc" }],
    take: q.limit ?? 3,
    select: {
      id: true,
      placedAt: true,
      status: true,
      items: {
        orderBy: { originalDishId: "asc" },
        take: 9,
        select: {
          originalDishId: true,
          dishNameSnapshot: true,
          quantity: true,
          unitPricePaise: true,
        },
      },
    },
  });
  // A comparison baseline is not an availability claim. Only live discovery
  // can supply eligible replacements and current menu records for approval.
  const ids = rows.flatMap((o) => o.items.map((i) => i.originalDishId));
  const comparison =
    q.compare && ids.length
      ? await prisma.dish.findMany({
          where: { id: { in: ids } },
          select: { id: true, spiceLevel: true, pricePaise: true },
        })
      : [];
  const current = new Map(
    comparison.map((d) => [
      d.id,
      { spice: d.spiceLevel, unitINR: d.pricePaise / 100 },
    ]),
  );
  return rows.map((o) => ({
    order_id: o.id,
    date: indiaDay(o.placedAt),
    placedAt: o.placedAt.toISOString(),
    status: o.status,
    truncated: o.items.length > 8,
    items: o.items
      .slice(0, 8)
      .map((i) => ({
        dish_id: i.originalDishId,
        name: i.dishNameSnapshot,
        quantity: i.quantity,
        historicalUnitINR: i.unitPricePaise / 100,
        comparison: current.get(i.originalDishId),
      })),
  }));
}
