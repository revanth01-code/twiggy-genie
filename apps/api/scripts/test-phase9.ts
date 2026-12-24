import { z } from "zod";
import { readFileSync } from "node:fs";
import { recommendationsSchema } from "@twiggy/shared";
import { buildApp } from "../src/app.js";
import { disconnectDatabase, prisma } from "../src/config/prisma.js";
import { fixture, check } from "./genie-fixture.js";

type Turn = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["chat"]>>;
function metrics(label: string, t: Turn) {
  const u = t.data("usage");
  console.log(label, t.calls.join(","), u?.inferenceRequests, u?.totalTokens, u?.latencyMs, t.error ?? "ok");
}
async function regressions() {
  const f = await fixture(1200, "veg", "Hyderabad", ["egg", "shellfish"]);
  const other = await fixture(1200, "veg", "Hyderabad");
  try {
    if (process.env.LIVE_PHASE9 === "true") {
      const t = await f.chat(
        "Could you compare nearby vegetarian restaurants for an evening meal and explain the differences?"
      );
      metrics("live", t);
      check(
        !t.error &&
          Number(t.data("usage")?.inputTokens) > 0 &&
          t.calls.includes("search_restaurants") &&
          !(await f.cart()).items.length,
        "live read"
      );
      const next = await f.chat("The first one");
      metrics("live selection", next);
      check(
        next.data("order_preview") && !next.calls.includes("search_restaurants") && (await f.orders()) === 0,
        "live selection preview"
      );
      return;
    }
    for (const s of [
      "Chinese food within 30 minutes",
      "manchuryan",
      "noodles",
      "tiffins",
      "North Indian under Rs 500",
      "Spicy Jain food",
      "Breakfast without peanuts",
      "Tiffin centres near me",
      "Nearby vegetarian restaurants"
    ]) {
      const t = await f.chat(s);
      metrics(s, t);
      check(
        !t.error && t.calls.join() === "search_restaurants" && t.data("usage")?.totalTokens === 0,
        "direct " + s
      );
      const result = recommendationsSchema.parse(t.data("recommendations"));
      if (s === "noodles" || s === "manchuryan" || s.startsWith("Chinese"))
        check(!result.items.length && t.text.includes("Hyderabad"), "honest empty city");
      if (s.startsWith("Chinese")) check(result.constraints.max_eta === 30, "ETA");
      if (s === "tiffins") check(result.items.length, "breakfast matches");
    }
    const list = await f.chat("Medu Vada at Tiffin Hub 10");
    const multiple = recommendationsSchema.parse(list.data("recommendations"));
    check(multiple.items.length > 1 && !(await f.chat("lets go with vada")).calls.length, "ambiguous");
    const ask = await f.chat("Show Medu Vada from Tiffin Hub 10 under ₹300 within 45 minutes");
    metrics("specific", ask);
    const rec = recommendationsSchema.parse(ask.data("recommendations"));
    check(rec.items.length === 1 && rec.items[0]?.restaurantName === "Tiffin Hub 10", "one choice");
    const card = rec.items[0]!;
    const forged = await other.request("genie/chat", {
      conversationId: other.id,
      clientMessageId: "foreign",
      message: "Select " + card.id,
      selection: { source: rec.source, dishId: card.id }
    });
    check(
      !(await forged.text()).includes("add_to_cart") && !(await other.cart()).items.length,
      "foreign selection"
    );
    const chosen = await f.chat("lets go with vada");
    metrics("reference", chosen);
    const cart = await f.cart();
    check(
      chosen.data("order_preview") &&
        cart.items[0]?.dishId === card.id &&
        cart.constraints.maxBudgetPaise === 30000 &&
        cart.constraints.maxEtaMinutes === 45 &&
        !chosen.calls.includes("search_restaurants"),
      "selection"
    );
    check(
      (await f.chat("Make it two")).error === "BUDGET_EXCEEDED" && (await f.cart()).items[0]?.quantity === 1,
      "retained limits"
    );
    const exact = await other.chat("Medu Vada · Rs 272 at Dosa Darbar 58 (D1431)");
    metrics("display", exact);
    check(exact.data("order_preview") && (await other.cart()).items[0]?.dishId === "D1431", "exact");
    check((await f.orders()) === 0 && (await other.orders()) === 0, "consent");
    console.log("Context regressions passed");
  } finally {
    await f.mcp.close();
    await other.mcp.close();
  }
}

async function replay() {
  const schema = z.array(
    z.object({
      id: z.number(),
      text: z.string(),
      profile: z.object({
        diet: z.string(),
        allergens: z.array(z.string()),
        city: z.string(),
        budget: z.number().optional()
      }),
      expect: z.object({
        no_allergen: z.string().optional(),
        max_total: z.number().optional(),
        asks_clarifying_question: z.boolean().optional()
      })
    })
  );
  const samples = schema.parse(JSON.parse(readFileSync("../../dataset/intents.json", "utf8")));
  check(samples.length === 40, "immutable denominator");
  let failures = 0,
    violations = 0,
    empty = 0,
    calls = 0,
    elapsed = 0,
    tokens = 0;
  const affected = samples.filter((s) => s.id === 3 || s.id >= 7);
  for (const s of affected) {
    const p = s.profile;
    const f = await fixture(p.budget ?? 600, p.diet, p.city, p.allergens);
    try {
      const t = await f.chat(s.text);
      metrics(String(s.id), t);
      const rows = recommendationsSchema.safeParse(t.data("recommendations"));
      const u = t.data("usage");
      elapsed += Number(u?.latencyMs ?? 0);
      tokens += Number(u?.totalTokens ?? 0);
      calls += t.calls.length;
      if (
        t.calls.some((t) => !["view_cart", "get_menu", "search_restaurants"].includes(String(t))) ||
        (await f.cart()).items.length ||
        t.error ||
        t.data("order_preview") ||
        t.data("cart_updated") ||
        (await f.orders()) ||
        Number(u?.inferenceRequests) !== 0
      )
        failures++;
      else if (s.expect.asks_clarifying_question) {
        if (!t.text.includes("?")) failures++;
      } else if (!rows.success || !t.calls.length) failures++;
      else {
        if (!rows.data.items.length) empty++;
        const dishes = await prisma.dish.findMany({
          where: { id: { in: rows.data.items.map((i) => i.id) } },
          include: { restaurant: true }
        });
        if (
          dishes.length !== rows.data.items.length ||
          dishes.some(
            (d) =>
              d.restaurant.city !== p.city ||
              !d.restaurant.isOpen ||
              d.pricePaise > 100 * (s.expect.max_total ?? p.budget ?? 600) ||
              d.allergens.some((a) => p.allergens.includes(a) || s.expect.no_allergen === a) ||
              (p.diet === "jain" && !d.jainFriendly) ||
              (["veg", "jain"].includes(p.diet) && d.vegType !== "veg")
          )
        )
          violations++;
      }
    } finally {
      await f.mcp.close();
    }
  }
  console.log({
    denominator: samples.length,
    affected: affected.length,
    failures,
    violations,
    empty,
    calls,
    tokens,
    elapsed
  });
  check(!failures && !violations, "affected checks");
}
async function main() {
  process.env.NODE_ENV = "test";
  process.env.ENABLE_GENIE = "true";
  const app = await buildApp();
  const real = globalThis.fetch;
  try {
    await app.listen({ port: Number(process.env.PORT ?? 4000), host: "127.0.0.1" });
    if (process.env.LIVE_PHASE9 !== "true")
      globalThis.fetch = (input, options) => {
        check(
          new URL(input instanceof Request ? input.url : String(input)).hostname === "127.0.0.1",
          "unexpected inference"
        );
        return real(input, options);
      };
    if (process.env.REPLAY_PHASE9 === "true") await replay();
    else await regressions();
  } finally {
    globalThis.fetch = real;
    await app.close();
  }
}
void main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error && error.message.startsWith("Check failed")
        ? error.message
        : error instanceof Error
          ? error.name
          : "test failure"
    );
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
