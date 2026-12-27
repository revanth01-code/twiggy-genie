import { it, expect, vi, beforeEach } from "vitest";
import { pastMeals } from "../../src/orders/history.js";
import { installHistory } from "../../src/genie/reorder.js";
import { Discovery } from "../../src/genie/discovery.js";
import { approveChange } from "../../src/genie/action.js";
import { createGenieToolRegistry } from "../../src/genie/tool-registry.js";
import { toolSetToSpecs } from "../../src/genie/tool-loop.js";

const db = vi.hoisted(() => ({
  orders: vi.fn(),
  branches: vi.fn(),
  dishes: vi.fn(),
}));
vi.mock("../../src/config/prisma.js", () => ({
  prisma: {
    order: { findMany: db.orders },
    restaurant: { findMany: db.branches },
    dish: { findMany: db.dishes },
  },
}));
const user = { id: "test-owner", profileVersion: 4 };
const id = "00000000-0000-4000-8000-000000000001";
const old = {
  id,
  status: "DELIVERED",
  placedAt: new Date("2026-12-25T19:00:00Z"),
  items: [
    {
      originalDishId: "D2101",
      quantity: 1,
      unitPricePaise: 21000,
      dishNameSnapshot: "Masala Dosa",
    },
    {
      originalDishId: "D2114",
      quantity: 1,
      unitPricePaise: 27200,
      dishNameSnapshot: "Mysore Masala Dosa",
    },
  ],
};
const restaurant = {
  id: "R085",
  name: "Sweet Corner 85",
  isOpen: true,
  city: "Bengaluru",
};
const items = old.items.map((i) => ({
  id: i.originalDishId,
  name: i.dishNameSnapshot,
  pricePaise: 27200,
  eligibility: "eligible",
}));
const cart = {
  id: "cart",
  restaurant: null,
  version: 1,
  items: [],
  totalPaise: 0,
  estimatedEtaMinutes: 19,
  effectiveBudgetPaise: 80000,
  estimatedLocationUsed: true,
  eligibilityIssues: [],
  constraints: {},
};
const selection = {
  order_id: id,
  items: [{ dish_id: "D2101", quantity: 2 }],
  excluded_allergens: ["peanut"],
  max_total: 600,
};
function setup(menu: Record<string, unknown> = { restaurant, items }, basket: Record<string, unknown> = cart) {
  const call = vi.fn(async (name: string, _args: Record<string, unknown>) => {
    if (name === "get_menu") return menu;
    if (name === "add_to_cart") {
      const quantity = Number(_args.quantity);
      return {
        cart: {
          ...cart,
          restaurant,
          version: 2,
          totalPaise: 27200 * quantity,
          items: [
            {
              dishId: "D2101",
              quantity,
              name: "Masala Dosa",
              unitPricePaise: 27200,
              subtotalPaise: 27200 * quantity,
            },
          ],
        },
      };
    }
    return { cart: basket };
  });
  const specs = toolSetToSpecs(createGenieToolRegistry(call));
  const publish = vi.fn();
  installHistory(
    specs,
    user,
    new Discovery("Bengaluru", { diet: "veg", excluded_allergens: ["soy"] }),
    call,
    publish,
    [],
  );
  const tool = (name: string) => specs.find((t) => t.name === name)!;
  return {
    call,
    specs,
    publish,
    read: tool("order_history"),
    repeat: tool("reorder_items"),
  };
}
beforeEach(() => {
  db.orders.mockReset().mockResolvedValue([old]);
  db.branches.mockResolvedValue([{ id: "R085" }]);
});

it("uses owner, placement day in India and bounded dish/cuisine filters without private columns", async () => {
  db.orders.mockResolvedValue([old, { ...old, id: "second" }]);
  const data = await pastMeals(
    user,
    { days_ago: 1, dish: "dosa", cuisine: "South Indian" },
    new Date("2026-12-26T19:00:00Z"),
  );
  expect(data).toHaveLength(2);
  expect(data[0]?.date).toBe("2026-12-26");
  const query = db.orders.mock.calls[0]?.[0];
  expect(query).toMatchObject({
    where: {
      userId: user.id,
      status: "DELIVERED",
      restaurantId: { in: ["R085"] },
      placedAt: {
        gte: new Date("2026-12-25T18:30Z"),
        lt: new Date("2026-12-26T18:30Z"),
      },
      items: { some: { dishNameSnapshot: { contains: "dosa" } } },
    },
    take: 3,
    orderBy: [{ placedAt: "desc" }, { id: "desc" }],
  });
  expect(Object.keys(query.select).sort()).toEqual([
    "id",
    "items",
    "placedAt",
    "status",
  ]);
  await expect(pastMeals(user, { userId: "foreign" })).rejects.toThrow();
  await expect(pastMeals(user, { limit: 100 })).rejects.toThrow();
  await expect(
    pastMeals(user, { date: "2026-12-25", days_ago: 1 }),
  ).rejects.toThrow();
});

it("never treats absent, cancelled, foreign or invented items as reorder authority", async () => {
  const { read, repeat, publish } = setup();
  db.orders
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ ...old, status: "CANCELLED" }]);
  await read.execute({ limit: 1 });
  expect(repeat.enabled?.()).toBe(false);
  expect(await read.execute({ status: "ALL" })).toMatchObject({
    ignored: true,
  });
  expect(db.orders).toHaveBeenCalledTimes(1);
  await expect(repeat.execute(selection)).rejects.toThrow();
  const cancelled = setup();
  await cancelled.read.execute({ status: "ALL" });
  expect(cancelled.repeat.enabled?.()).toBe(false);
  await expect(cancelled.repeat.execute(selection)).rejects.toThrow();
  const next = setup();
  await next.read.execute({});
  await expect(
    next.repeat.execute({
      ...selection,
      order_id: "00000000-0000-4000-8000-000000000099",
    }),
  ).rejects.toThrow();
  await expect(
    next.repeat.execute({
      ...selection,
      items: [{ dish_id: "D9999", quantity: 1 }],
    }),
  ).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
  expect(next.publish).not.toHaveBeenCalled();
});

it.each([
  ["closed", { restaurant: { ...restaurant, isOpen: false }, items }, cart],
  ["unavailable", { restaurant, items: [] }, cart],
  [
    "new allergy",
    { restaurant, items: [{ ...items[0], eligibility: "allergen" }] },
    cart,
  ],
  [
    "diet changed",
    { restaurant, items: [{ ...items[0], eligibility: "diet" }] },
    cart,
  ],
  ["budget", { restaurant, items }, { ...cart, effectiveBudgetPaise: 50000 }],
  [
    "different branch",
    { restaurant, items },
    { ...cart, restaurant: { ...restaurant, id: "R001" } },
  ],
] as const)("rejects %s before proposal", async (_, menu, basket) => {
  const { read, repeat, publish } = setup(menu, basket);
  await read.execute({});
  await expect(repeat.execute(selection)).rejects.toThrow();
  expect(publish).not.toHaveBeenCalled();
});

it("rechecks quantity, current price and filters before an explicitly approved subset", async () => {
  const { read, repeat, publish, specs, call } = setup();
  await read.execute({ limit: 1 });
  await repeat.execute(selection);
  const change = publish.mock.calls[0]?.[0];
  expect(change.summary).toContain("previously ₹210");
  expect(change.summary).toContain("₹544");
  expect(call.mock.calls[1]?.[1]).toMatchObject({
    diet: "veg",
    excluded_allergens: ["soy", "peanut"],
    max_price: 600,
  });
  expect(call.mock.calls.map((c) => c[0])).not.toContain("add_to_cart");
  const previous = {
    role: "ASSISTANT",
    structuredEvents: [{ event: "action_proposed", data: change }],
  };
  await expect(
    approveChange(call, specs, previous, change.actionId, 5),
  ).rejects.toThrow();
  await approveChange(call, specs, previous, change.actionId, 4);
  expect(call).toHaveBeenLastCalledWith("add_to_cart", {
    dish_id: "D2101",
    quantity: 2,
    expected_version: 1,
  });
  await expect(
    approveChange(
      call,
      specs,
      { role: "ASSISTANT", structuredEvents: [] },
      change.actionId,
      4,
    ),
  ).rejects.toThrow();
  expect(call.mock.calls.filter((c) => c[0] === "add_to_cart")).toHaveLength(1);
});

it("checks aggregate cost and makes each additional line a new approval", async () => {
  const { read, repeat, publish, specs, call } = setup();
  await read.execute({});
  const both = old.items.map((i) => ({
    dish_id: i.originalDishId,
    quantity: 1,
  }));
  await expect(
    repeat.execute({ ...selection, items: both, max_total: 500 }),
  ).rejects.toThrow();
  await repeat.execute({ ...selection, items: both });
  const change = publish.mock.calls[0]?.[0];
  const next = vi.fn();
  await approveChange(
    call,
    specs,
    {
      role: "ASSISTANT",
      structuredEvents: [{ event: "action_proposed", data: change }],
    },
    change.actionId,
    4,
    next,
  );
  expect(next.mock.calls[0]?.[0].args.dish_id).toBe("D2114");
  expect(next.mock.calls[0]?.[0].actionId).not.toBe(change.actionId);
  expect(call.mock.calls.filter((c) => c[0] === "add_to_cart")).toHaveLength(1);
});

it("uses current comparison data independently of historical spend", async () => {
  db.dishes.mockResolvedValue([
    { id: "D2101", pricePaise: 27200, spiceLevel: 4 },
  ]);
  const result = await pastMeals(user, {
    date: "2026-12-26",
    compare: true,
    limit: 1,
  });
  expect(result[0]?.items[0]).toMatchObject({
    historicalUnitINR: 210,
    comparison: { unitINR: 272, spice: 4 },
  });
  expect(db.orders.mock.calls[0]?.[0].take).toBe(1);
});

it("invalidates a proposed reorder if the menu price changes before approval", async () => {
  const live = { restaurant, items: items.map((i) => ({ ...i })) };
  const { read, repeat, publish, call, specs } = setup(live);
  await read.execute({});
  await repeat.execute(selection);
  const change = publish.mock.calls[0]?.[0];
  live.items[0]!.pricePaise += 100;
  await expect(
    approveChange(
      call,
      specs,
      {
        role: "ASSISTANT",
        structuredEvents: [{ event: "action_proposed", data: change }],
      },
      change.actionId,
      4,
    ),
  ).rejects.toThrow();
  expect(call.mock.calls.map((c) => c[0])).not.toContain("add_to_cart");
});
