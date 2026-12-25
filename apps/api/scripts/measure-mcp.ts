import { z } from "zod";
import { buildApp } from "../src/app.js";
import { fixture } from "./genie-fixture.js";
import {
  measureCheckout,
  prisma,
  disconnectDatabase,
} from "../src/config/prisma.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

async function run() {
  if (
    process.env.MCP_QUERY_TIMING !== "true" ||
    process.env.ENABLE_ORDER_SIMULATOR !== "false"
  )
    throw new Error("Use isolated timing mode");
  const app = await buildApp();
  const client = new Client({ name: "selection-timer", version: "1" });
  const samples: number[] = [];
  prisma.$on("query", (e) => samples.push(e.duration));
  async function time<T>(name: string, job: () => Promise<T>) {
    samples.length = 0;
    const start = performance.now();
    const result = await job();
    console.log(
      "timing",
      name,
      Math.round(performance.now() - start),
      samples.length,
      samples.reduce((a, b) => a + b, 0),
    );
    return result;
  }
  try {
    console.log(
      "timing acquire cold/warm",
      await measureCheckout(),
      await measureCheckout(),
    );
    const origin = await app.listen({
      host: "127.0.0.1",
      port:
        process.env.DIALOGUE_TIMING === "true"
          ? z.coerce.number().int().positive().parse(process.env.PORT)
          : 0,
    });
    if (process.env.DIALOGUE_TIMING === "true") {
      const user = await fixture();
      try {
        for (const [label, text] of [
          ["search", "North Indian under 450"],
          ["refine", "for 550?"],
          ["pending", "within"],
          ["answer", "45"],
        ] as const) {
          const turn = await time(label, () => user.chat(text));
          if (turn.error) throw new Error("turn failed");
          console.log("timing tools", label, turn.calls.length);
        }
      } finally {
        await user.mcp.close();
      }
      return;
    }
    const response = await fetch(origin + "/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        city: "Hyderabad",
        diet: "veg",
        budget: 1200,
        allergens: ["egg", "shellfish"],
      }),
    });
    if (!response.ok) {
      console.error("Evaluation user creation failed", response.status);
      throw new Error("Evaluation endpoint failed");
    }
    const { token } = z
      .object({ token: z.string() })
      .parse(await response.json());
    await time("initialize", () =>
      client.connect(
        new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
          requestInit: { headers: { Authorization: "Bearer " + token } },
        }),
      ),
    );
    await time("list", () => client.listTools());
    async function call(name: string, args: Record<string, unknown> = {}) {
      const r = await time(name, () =>
        client.callTool({ name, arguments: args }),
      );
      if (r.isError) {
        const failure = z
          .object({ error: z.object({ code: z.string().regex(/^[A-Z_]+$/) }) })
          .safeParse(r.structuredContent);
        console.error(
          "tool failed",
          name,
          failure.data?.error.code ?? "protocol error",
        );
      }
      return z
        .object({
          success: z.literal(true),
          preview: z
            .object({
              confirmation_id: z.string(),
              totalPaise: z.number(),
              requires_additional_confirmation: z.boolean(),
            })
            .optional(),
          order: z.object({ id: z.string().uuid() }).optional(),
          items: z.array(z.object({ id: z.string() })).optional(),
        })
        .parse(r.structuredContent);
    }
    const { items } = await call("get_menu", {
      restaurant_id: "R010",
      query: "Medu Vada",
      max_price: 300,
      max_eta: 45,
    });
    if (items?.length !== 1 || !items[0]) throw new Error("selection");
    await call("view_cart");
    await call("set_order_constraints", { max_total: 300, max_eta: 45 });
    await call("add_to_cart", { dish_id: items[0].id, quantity: 1 });
    const { preview } = await call("preview_order");
    if (
      !preview ||
      preview.totalPaise > 30000 ||
      preview.requires_additional_confirmation
    )
      throw new Error("unexpected sandbox preview");
    const { order } = await call("place_order", {
      confirmation_id: preview.confirmation_id,
    });
    if (!order) throw new Error("sandbox order");
    await call("track_order", { order_id: order.id });
    await call("cancel_order", { order_id: order.id });
    await call("search_restaurants", { limit: 3 });
    await call("update_cart", { operation: "clear" });
  } finally {
    await client.close();
    await app.close();
  }
}
run()
  .catch((e: unknown) => {
    console.error("timing failed", e instanceof Error ? e.name : "unknown");
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
