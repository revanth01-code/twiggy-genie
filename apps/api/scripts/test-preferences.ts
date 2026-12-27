// Real HTTP, SSE, PostgreSQL and MCP. Only Gemini responses are controlled.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { GenieMcpClient } from "../src/genie/mcp-client.js";
import { buildApp } from "../src/app.js";
import { disconnectDatabase } from "../src/config/prisma.js";
import { decode } from "./m6/driver.js";
import { preferences } from "../src/preferences.js";

function check(ok: unknown, label: string): asserts ok {
  if (!ok) throw new Error(label);
  console.log("PASS", label);
}
const original = globalThis.fetch;
const responses: unknown[][] = [];
async function main() {
  const port = Number(process.env.PORT);
  if (
    !["localhost", "127.0.0.1"].includes(
      new URL(process.env.DATABASE_URL ?? "").hostname,
    )
  )
    throw Error("Use a local test database");
  process.env.GEMINI_API_KEY = "controlled-provider";
  process.env.ENABLE_GENIE = "true";
  process.env.GENIE_SIMPLE_AGENT = "true";
  process.env.ENABLE_EVAL_TOKEN = "true";
  const app = await buildApp();
  const host = await app.listen({ host: "127.0.0.1", port });
  const clients: GenieMcpClient[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "127.0.0.1") return original(input, init);
    if (url.hostname !== "generativelanguage.googleapis.com")
      throw Error("Unexpected provider");
    const parts = responses.shift();
    if (!parts) throw Error("Unexpected model step");
    return Response.json({
      candidates: [{ content: { parts } }],
      usageMetadata: {
        promptTokenCount: 100,
        candidatesTokenCount: 10,
        totalTokenCount: 110,
      },
    });
  };
  async function client(diet = "veg") {
    const token = z
      .object({ token: z.string() })
      .parse(
        await (
          await fetch(host + "/api/eval/token", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              city: "Hyderabad",
              diet,
              allergens: ["peanut"],
              budget: 500,
            }),
          })
        ).json(),
      ).token;
    const mcp = new GenieMcpClient(token);
    clients.push(mcp);
    await mcp.connect();
    const api = async (path: string, body: unknown = {}, method = "POST") => {
      const result = await fetch(host + "/api/" + path, {
        method,
        headers: {
          authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!result.ok) throw Error("Application HTTP " + result.status);
      return result;
    };
    const conversationId = z
      .object({ id: z.string() })
      .parse(await (await api("genie/conversations")).json()).id;
    const chat = async (turn: object) =>
      decode(
        await (
          await api("genie/chat", {
            conversationId,
            clientMessageId: randomUUID(),
            ...turn,
          })
        ).text(),
      );
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await mcp.callTool(name, args);
      return z
        .object({
          success: z.boolean(),
          preferences: preferences.optional(),
          cart: z
            .object({
              items: z.array(z.object({ dishId: z.string() })),
              eligibilityIssues: z.array(z.string()),
            })
            .optional(),
          preview: z.object({ confirmation_id: z.string() }).optional(),
        })
        .parse(r.structuredContent);
    };
    return { api, chat, call, mcp };
  }
  function tool(name: string, args: object) {
    responses.push([
      { functionCall: { name, args }, thoughtSignature: "controlled" },
    ]);
  }
  try {
    const a = await client(),
      b = await client();
    const read = async () => (await a.call("get_my_preferences")).preferences!;
    check(
      (await a.mcp.listTools()).tools.filter(
        (t) => t.name.endsWith("_my_preferences") && t.outputSchema,
      ).length === 3,
      "Three typed preference tools",
    );
    check(
      (await a.mcp.callTool("get_my_preferences", { userId: "other" })).isError,
      "No arbitrary user selector",
    );
    await a.api("cart/items", { dish_id: "D0088", quantity: 1 });
    await a.api("cart", {}, "DELETE");
    await a.api("users/profile", { budget: 600 }, "PATCH");
    tool("add_to_cart", { dish_id: "D0088", quantity: 1 });
    const add = await a.chat({ message: "Add one Paneer Biryani Combo" });
    check(
      add.action && add.text.includes("286"),
      "D0088 verified ₹286 proposal",
    );
    const receipt = await a.chat({ actionId: add.action.actionId });
    check(
      !receipt.error &&
        (await a.call("view_cart")).cart?.items[0]?.dishId === "D0088",
      "D0088 approval after profile edit",
    );
    const old = (await a.call("preview_order")).preview;
    check(old, "Initial preview");
    tool("update_my_preferences", {
      preferred_spice_level: 2,
      preferred_cuisines: ["North Indian"],
      disliked_ingredients: ["onion"],
    });
    const change = await a.chat({
      message: "Yaad rakho, halka spicy North Indian pasand hai, onion nahi",
    });
    check(
      change.action && (await read()).preferred_spice_level === null,
      "No write before approval",
    );
    const saved = await a.chat({ actionId: change.action.actionId });
    check(
      !saved.error && (await read()).preferred_spice_level === 2,
      "Chat approval visible through MCP",
    );
    check(
      !(await a.call("place_order", { confirmation_id: old.confirmation_id }))
        .success,
      "Old confirmation invalid",
    );
    check(
      (await a.call("preview_order")).success,
      "Eligible cart retained and fresh preview works",
    );
    check(
      (await a.call("update_my_preferences", { budget: 450 })).success,
      "MCP budget update",
    );
    tool("get_my_preferences", {});
    responses.push([{ text: "Your saved budget is ₹450." }]);
    const answer = await a.chat({ message: "నా బడ్జెట్ ఎంత?" });
    check(
      answer.calls.includes("get_my_preferences") &&
        !answer.error &&
        answer.text.includes("450"),
      "MCP budget visible to chat",
    );
    tool("search_restaurants", { max_price: 300, excluded_allergens: [] });
    tool("recommend_dishes", { message: "Which dish?", dish_ids: [] });
    responses.push([{ text: "Which dish?" }]);
    const temporary = await a.chat({ message: "Today keep it under ₹300." });
    check(
      temporary.calls.includes("search_restaurants") &&
        (await read()).budget === 450,
      "Temporary filter did not persist",
    );
    check(
      !(await a.call("update_my_preferences", { diet: "nonveg" })).success,
      "Diet cannot weaken",
    );
    const before = await read();
    const both = await Promise.all(
      ["dairy", "soy"].map((allergen) =>
        a.call("update_my_preferences", {
          expected_version: before.version,
          allergens: [allergen],
        }),
      ),
    );
    check(
      both.filter((r) => r.success).length === 1,
      "Concurrent version check",
    );
    await a.call("update_my_preferences", { allergens: ["dairy"] });
    const conflict = (await a.call("view_cart")).cart;
    check(
      conflict?.items.length === 1 &&
        conflict.eligibilityIssues.some((s) => s.includes("Paneer Biryani")),
      "Conflicting item identified and retained",
    );
    check(!(await a.call("preview_order")).success, "Allergen blocks checkout");
    check(
      (await a.call("reset_my_preferences", { confirmed: true })).success,
      "Explicit taste reset",
    );
    const reset = await read();
    check(
      reset.preferred_spice_level === null &&
        reset.allergens.includes("peanut") &&
        reset.allergens.includes("dairy") &&
        reset.budget === 450,
      "Reset preserves safety",
    );
    check(
      (await b.call("get_my_preferences")).preferences?.budget === 500 &&
        (await b.call("view_cart")).cart?.items.length === 0,
      "Account isolation",
    );
    const c = await client("nonveg");
    check(
      (await c.call("set_order_constraints", { diet: "nonveg" })).success,
      "Original cart diet",
    );
    check(
      (await c.call("add_to_cart", { dish_id: "D0088", quantity: 1 })).success,
      "Eligible vegetarian line under original diet",
    );
    check(
      (await c.call("update_my_preferences", { diet: "veg" })).success,
      "Tighten saved diet",
    );
    check(
      (await c.call("preview_order")).success,
      "Stricter saved diet preserves eligible lines under older cart constraint",
    );
    const city = await c.call("update_my_preferences", { city: "Mumbai" });
    check(
      city.preferences?.city === "Mumbai" &&
        !(await c.call("preview_order")).success,
      "City change blocks wrong city preview",
    );
    const d = await client();
    await d.call("update_my_preferences", {
      city: "Mumbai",
      budget: 350,
      allergens: ["dairy"],
    });
    const found = await d.mcp.callTool("search_restaurants", {
      open_only: true,
      diet: "veg",
      excluded_allergens: ["dairy"],
      max_price: 350,
    });
    const rows = z
      .object({
        items: z
          .array(
            z.object({
              eligibleDishSummaries: z
                .array(
                  z.object({
                    vegType: z.string(),
                    allergens: z.array(z.string()),
                    pricePaise: z.number(),
                  }),
                )
                .min(1),
            }),
          )
          .min(1),
      })
      .parse(found.structuredContent);
    check(
      rows.items.every((r) =>
        r.eligibleDishSummaries.every(
          (item) =>
            item.vegType === "veg" &&
            !item.allergens.includes("dairy") &&
            item.pricePaise <= 35000,
        ),
      ),
      "Scenario 14 has grounded eligible options",
    );
  } finally {
    globalThis.fetch = original;
    await Promise.all(clients.map((c) => c.close()));
    await app.close();
    await disconnectDatabase();
  }
}
main().catch((e) => {
  console.error(
    "FAILED",
    e instanceof Error && /^[\w ₹]+$/u.test(e.message)
      ? e.message
      : "Check fixture or response schema",
  );
  process.exitCode = 1;
});
