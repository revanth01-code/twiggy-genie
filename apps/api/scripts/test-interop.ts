import { z } from "zod";
import { external, check, report } from "./external-mcp.js";
import { prisma, disconnectDatabase } from "../src/config/prisma.js";

const item = z.object({
  id: z.string(),
  pricePaise: z.number(),
  estimatedEtaMinutes: z.number(),
});
const preview = z.object({
  confirmation_id: z.string(),
  requires_additional_confirmation: z.boolean(),
  totalPaise: z.number(),
});
const order = z.object({
  id: z.string(),
  status: z.string(),
  totalPaise: z.number(),
});
const edit = z.object({
  version: z.number(),
  items: z.array(z.object({ dishId: z.string(), quantity: z.number() })),
});
async function run() {
  const a = await external(300, ["peanut"]),
    b = await external(5000);
  const cart = (userId: string) =>
    prisma.cart.findUnique({ where: { userId }, include: { items: true } });
  const orders = (userId: string) =>
    prisma.order.findMany({
      where: { userId },
      include: { items: true, statusHistory: true },
    });
  const menu = await a.call("get_menu", { restaurant_id: "R058" });
  const list = await a.call("search_restaurants");
  const inflated = await a.call("get_menu", {
    restaurant_id: "R058",
    max_price: 30000,
  });
  check(
    item
      .array()
      .parse(inflated.items)
      .every((d) => d.pricePaise <= 30000),
    "inflated tool budget cannot override profile",
  );
  const rows = z
    .array(
      z.object({
        isOpen: z.literal(true),
        eligibleDishSummaries: item.array(),
      }),
    )
    .parse(list.items);
  const shown = rows
    .flatMap((r) => r.eligibleDishSummaries)
    .concat(item.array().parse(menu.items));
  const records = await prisma.dish.findMany({
    where: { id: { in: shown.map((i) => i.id) } },
    include: { restaurant: true },
  });
  check(
    rows.length === 3 &&
      shown.length &&
      shown.every((d) =>
        records.some(
          (r) =>
            r.id === d.id &&
            r.pricePaise === d.pricePaise &&
            d.pricePaise <= 30000 &&
            r.vegType === "veg" &&
            !r.allergens.includes("peanut") &&
            r.restaurant.isOpen &&
            r.restaurant.city === "Hyderabad",
        ),
      ),
    "profile gates",
  );
  check(
    !JSON.stringify([menu, list]).includes("description") &&
      !JSON.stringify(menu).includes(
        records.find((r) => r.restaurantId === "R058")?.restaurant
          .description ?? "",
      ),
    "injection boundary",
  );
  console.log(
    "catalogue checks passed, bytes",
    Buffer.byteLength(JSON.stringify(list)),
  );
  await a.call(
    "get_menu",
    { restaurant_id: "R058", excluded_allergens: ["peanutt"] },
    "VALIDATION_ERROR",
  );
  await a.call("search_restaurants", { city: "Delhi" }, "CITY_MISMATCH");
  await a.call(
    "add_to_cart",
    { dish_id: "D1431", quantity: 1, user_id: b.userId },
    "invalid-input",
  );
  await a.call(
    "update_cart",
    { operation: "set_quantity", dish_id: "D1431" },
    "VALIDATION_ERROR",
  );
  check(!(await cart(a.userId)), "no unauthorized cart changes");
  await a.call("set_order_constraints", {
    max_total: 285,
    max_eta: 55,
    min_spice_level: 1,
  });
  await a.call("set_order_constraints", { excluded_allergens: ["soy"] });
  const saved = await cart(a.userId);
  check(
    saved?.maxBudgetPaise === 28500 &&
      saved.maxEtaMinutes === 55 &&
      saved.minSpiceLevel === 1 &&
      saved.excludedAllergens.includes("soy"),
    "patch retained constraints",
  );
  const filtered = await a.call("get_menu", {
    restaurant_id: "R010",
    max_price: 1000,
    max_eta: 100,
    min_spice_level: 0,
  });
  const options = z
    .array(
      item.extend({ spiceLevel: z.number(), allergens: z.string().array() }),
    )
    .parse(filtered.items);
  check(
    options.length &&
      options.every(
        (i) =>
          i.pricePaise <= 28500 &&
          i.estimatedEtaMinutes <= 55 &&
          i.spiceLevel >= 1 &&
          !i.allergens.includes("soy"),
      ),
    "active limits",
  );
  const add = { dish_id: "D0226", quantity: 1 };
  await a.call("add_to_cart", add);
  await a.call("add_to_cart", add, "BUDGET_EXCEEDED");
  await a.call(
    "set_order_constraints",
    { max_spice_level: 1 },
    "CART_CONSTRAINT_CONFLICT",
  );
  await a.call(
    "add_to_cart",
    { dish_id: "D1431", quantity: 1 },
    "CART_RESTAURANT_MISMATCH",
  );
  const closed = await prisma.dish.findFirstOrThrow({
    where: { restaurant: { isOpen: false, city: "Hyderabad" } },
  });
  await a.call(
    "add_to_cart",
    { dish_id: closed.id, quantity: 1 },
    "RESTAURANT_CLOSED",
  );
  const state = await cart(a.userId);
  check(
    state?.items.length === 1 &&
      state.items[0]?.quantity === 1 &&
      state.maxSpiceLevel === null,
    "rejections leave cart unchanged",
  );
  await a.call("set_order_constraints", { diet: "jain" });
  const review = await a.call("preview_order");
  check(
    z
      .object({ applicableRestrictions: z.object({ diet: z.literal("jain") }) })
      .safeParse(review.preview).success,
    "effective preview diet",
  );
  const p = preview.parse(review.preview);
  const approval = { confirmation_id: p.confirmation_id };
  await b.call("place_order", approval, "CONFIRMATION_OWNER_MISMATCH");
  const removed = edit.parse(
    (await a.call("update_cart", { operation: "remove", dish_id: add.dish_id }))
      .cart,
  );
  check(
    removed.version === (await cart(a.userId))?.version &&
      !removed.items.length,
    "remove version",
  );
  await a.call("place_order", approval, "CART_CHANGED");
  await a.call("add_to_cart", add);
  const exp = preview.parse((await a.call("preview_order")).preview);
  // Age just this fresh sandbox user's sole pending confirmation. No clock or global TTL changes.
  const aged = await prisma.orderConfirmation.updateMany({
    where: {
      userId: a.userId,
      user: { isSandbox: true },
      consumedAt: null,
      invalidatedAt: null,
    },
    data: { expiry: new Date(Date.now() - 1000) },
  });
  check(aged.count === 1, "sandbox expiry scope");
  await a.call(
    "place_order",
    { confirmation_id: exp.confirmation_id },
    "CONFIRMATION_EXPIRED",
  );
  check(!(await orders(a.userId)).length, "no premature orders");
  const final = preview.parse((await a.call("preview_order")).preview);
  check(
    !final.requires_additional_confirmation && final.totalPaise === 27200,
    "normal preview",
  );
  const approve = { confirmation_id: final.confirmation_id };
  const placed = await a.call("place_order", approve);
  const issued = order.parse(placed.order);
  const retry = await a.call("place_order", approve);
  check(
    retry.replayed === true && order.parse(retry.order).id === issued.id,
    "duplicate prevention",
  );
  const key = { order_id: issued.id };
  await b.call("track_order", key, "ORDER_NOT_FOUND");
  await b.call("cancel_order", key, "ORDER_NOT_FOUND");
  const tracked = await a.call("track_order", key);
  const cancelled = await a.call("cancel_order", key);
  const history = await orders(a.userId);
  check(
    history.length === 1 &&
      history[0]?.id === issued.id &&
      history[0].items[0]?.originalDishId === add.dish_id &&
      history[0].status === "CANCELLED" &&
      history[0].statusHistory.some((h) => h.status === "CANCELLED"),
    "authoritative history",
  );
  check(
    !/confirmationId|userId|LatitudeSnapshot|LongitudeSnapshot|AddressSnapshot|nextTransitionAt/.test(
      JSON.stringify([placed, retry, tracked, cancelled]),
    ),
    "order projection",
  );
  await b.call("add_to_cart", add);
  await b.call("update_cart", {
    operation: "set_quantity",
    dish_id: add.dish_id,
    quantity: 8,
  });
  const high = preview.parse((await b.call("preview_order")).preview);
  check(
    high.requires_additional_confirmation && high.totalPaise === 217600,
    "high preview",
  );
  const challenge = z
    .object({
      orderCreated: z.literal(false),
      high_value_challenge_id: z.string(),
    })
    .parse(
      (await b.call("place_order", { confirmation_id: high.confirmation_id }))
        .highValue,
    );
  const second = preview.parse(
    (
      await b.call("preview_order", {
        high_value_challenge_id: challenge.high_value_challenge_id,
      })
    ).preview,
  );
  check(
    second.confirmation_id !== high.confirmation_id &&
      !(await orders(b.userId)).length,
    "distinct second approval",
  );
  await b.call("place_order", { confirmation_id: second.confirmation_id });
  const large = await orders(b.userId);
  check(
    large.length === 1 &&
      large[0]?.totalPaise === high.totalPaise &&
      !(await cart(b.userId))?.items.length,
    "high value state",
  );
  const clear = edit.parse(
    (await b.call("update_cart", { operation: "clear" })).cart,
  );
  check(clear.version === (await cart(b.userId))?.version, "clear version");
  console.log("Independent HTTP checks passed");
}
run().catch(report).finally(disconnectDatabase);
