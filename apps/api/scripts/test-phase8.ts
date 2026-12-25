import { z } from "zod";
import { buildApp } from "../src/app.js";
import { disconnectDatabase, prisma } from "../src/config/prisma.js";
import { fixture, check, parseEvents } from "./genie-fixture.js";
import { closeOrderStreams, subscriberCount } from "../src/orders/order-events.js";
import { OrderSimulator } from "../src/simulator/order-simulator.js";
import { preferences } from "../src/genie/preferences.js";
import { setTimeout as delay } from "node:timers/promises";

async function main() {
  process.env.NODE_ENV = "test";
  process.env.ENABLE_GENIE = "true";
  const app = await buildApp();
  const sim = new OrderSimulator();
  await app.listen({
    host: "127.0.0.1",
    port: Number(process.env.PORT ?? 4000),
  });
  const f = await fixture(),
    other = await fixture(3000, "jain");
  const real = globalThis.fetch;
  try {
    if (process.env.LIVE_HINGLISH === "true") {
      const t = await f.chat("Bhai 300 ke andar kuch spicy veg mangwa do.");
      console.log(
        "Live Hinglish",
        t.calls,
        t.data("usage"),
        t.error,
        (await f.cart()).items,
      );
      check(
        Number(t.data("usage")?.inputTokens) > 0 &&
          !t.error &&
          t.data("order_preview") &&
          (await f.orders()) === 0,
        "Hinglish live preview",
      );
      return;
    }
    globalThis.fetch = async (url, init) => {
      const target = new URL(url instanceof Request ? url.url : String(url));
      check(target.hostname === "127.0.0.1", "unexpected external inference");
      return real(url, init);
    };
    const turn = await f.chat("noeth indian under 300");
    check(
      turn.text.includes("Assuming you meant North Indian.") &&
        turn.calls.length === 1 &&
        turn.data("usage")?.totalTokens === 0,
      "typo",
    );
    const args = z
      .object({ max_price: z.literal(300), cuisine: z.literal("north indian") })
      .parse(turn.data("tool_call")?.arguments);
    check(
      args && turn.text.includes("₹") && !(await f.cart()).items.length,
      "eligible results",
    );
    check(
      (await prisma.genieMessage.count({
        where: { conversationId: f.id, content: "noeth indian under 300" },
      })) === 1,
      "original history",
    );
    const example = await f.chat("noeth indian");
    console.log(
      "Measurement",
      example.data("usage"),
      example.data("tool_call")?.arguments,
      example.data("tool_result"),
      example.text,
    );
    check(
      example.calls.length === 1 && example.text.includes("₹"),
      "one actual restaurant search",
    );
    check(
      (await f.chat("Order my usual.")).text.includes("No delivered"),
      "empty",
    );
    const address = "12 Test Street, Bengaluru";
    check(
      (await f.request("users/profile", { address }, "PATCH")).ok,
      "address",
    );
    const ids: string[] = [];
    const place = async () => {
      await f.tool("add_to_cart", { dish_id: "D2107", quantity: 1 });
      const preview = await f.chat("Preview");
      check(
        z
          .object({ deliveryAddress: z.literal(address) })
          .safeParse(preview.data("order_preview")?.preview).success,
        "address preview",
      );
      const t = await f.chat("Order confirm kar do.");
      const id = z
        .object({ id: z.string() })
        .parse(t.data("order_placed")?.order).id;
      ids.push(id);
      check(
        (await f.json("orders/" + id)).deliveryAddressSnapshot === address,
        "address history",
      );
      return "orders/" + id + "/events";
    };
    const path = await place();
    check((await other.request(path)).status === 404, "ownership");
    const first = await f.request(path);
    check(
      first.ok && first.body && subscriberCount(ids[0]!) === 1,
      "subscribe",
    );
    await first.body.cancel();
    await delay(250);
    check(!subscriberCount(ids[0]!), "disconnect");
    const response = await f.request(path);
    const stream = response.text();
    const path2 = await place();
    const stream2 = (await f.request(path2)).text();
    // Use the actual persisted schedule and the production recovery loop.
    await sim.wake();
    const complete = await Promise.race([
      Promise.all([stream, stream2]),
      delay(90000, null, { ref: false }),
    ]);
    check(complete, "terminal timeout");
    const stages = parseEvents(complete[0]).events.map((e) => e.data.status);
    console.log("SSE", stages);
    check(
      stages.join() ===
        "PLACED,ACCEPTED,PREPARING,OUT_FOR_DELIVERY,DELIVERED" &&
        !subscriberCount(ids[0]!),
      "persisted delivery events",
    );
    check(
      parseEvents(await (await f.request(path)).text()).data("order_status")
        ?.status === "DELIVERED",
      "terminal reconnect",
    );
    const prefs = await preferences(f.userId);
    check(
      prefs.recentRepeat === "D2107" &&
        prefs.restaurants[0]?.[1] === 2 &&
        prefs.cuisines[0]?.[1] === 2,
      "repeated",
    );
    check(
      (await other.chat("My usual")).text.includes("No delivered"),
      "isolated",
    );
    const usual = await f.chat("Mera usual order batao.");
    console.log("Memory", usual.text);
    check(
      usual.text.includes("D2107") &&
        (await f.chat("What did I order last time?")).text.includes(
          "Rava Upma",
        ),
      "history",
    );
    check(
      (await f.chat("Order my usual.")).data("order_preview") &&
        (await f.orders()) === 2,
      "usual preview only",
    );
    check(
      (await f.chat("Isko do kar do.")).data("order_preview") &&
        (await f.cart()).items[0]?.quantity === 2,
      "quantity",
    );
    check(
      !(await f.chat("Order confirm kar do, isko do kar do.")).calls.length &&
        (await f.orders()) === 2,
      "ambiguous",
    );
    await f.chat("Preview");
    check(
      (await f.request("users/profile", { address: "13 Test Street" }, "PATCH"))
        .ok,
      "change address",
    );
    check(
      (await f.chat("yes")).error && (await f.orders()) === 2,
      "stale address",
    );
    await f.tool("update_cart", { operation: "clear" });
    for (const change of [
      { allergens: ["gluten"] },
      { allergens: [], budget: 200 },
    ]) {
      check(
        (await f.request("users/profile", change, "PATCH")).ok,
        "change restrictions",
      );
      check(
        (await f.chat("Suggest something I normally eat.")).text.includes(
          "unavailable",
        ) && !(await f.cart()).items.length,
        "changed restrictions",
      );
    }
    console.log(
      "Passed address, delivery, memory, isolation, changed restrictions and quantity",
    );
    await other.tool("add_to_cart", { dish_id: "D2102", quantity: 5 });
    await other.chat("Preview");
    check(
      (await other.chat("Order confirm kar do.")).data(
        "high_value_confirmation_required",
      ) && !(await other.orders()),
      "separate confirmation",
    );
    const placed = await other.chat("ऑर्डर कन्फर्म कर दो");
    const id = z
      .object({ id: z.string() })
      .parse(placed.data("order_placed")?.order).id;
    const cancelled = (await other.request("orders/" + id + "/events")).text();
    check(
      (await other.chat("Track my order")).calls.includes("track_order"),
      "track",
    );
    check(
      !(await f.chat("Cancel my order " + id)).calls.length,
      "foreign cancellation rejected",
    );
    check(
      (await other.chat("Cancel my order")).calls.includes("cancel_order"),
      "cancel",
    );
    check(
      parseEvents(await cancelled).events.at(-1)?.data.status === "CANCELLED" &&
        !subscriberCount(id) &&
        !(await preferences(other.userId)).last,
      "cancel event",
    );
    console.log(
      "Passed high-value, track_order, cancel_order and cancelled history",
    );
  } finally {
    globalThis.fetch = real;
    closeOrderStreams();
    await sim.stop();
    await f.mcp.close();
    await other.mcp.close();
    await app.close();
  }
}
void main()
  .catch((e: unknown) => {
    console.error(
      e instanceof Error && e.message.startsWith("Check failed")
        ? e.message
        : e instanceof Error
          ? e.name
          : "failed",
    );
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
