// Run from the repository root. Only original customer text reaches chat.
// Stop at the first human decision. Never approve a write on a user's behalf.
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { genieEventSchema, evalTokenRequestSchema } from "@twiggy/shared";

const url = new URL(process.argv[2] ?? "http://127.0.0.1:4000");
if (
  url.protocol !== "https:" &&
  !["localhost", "127.0.0.1"].includes(url.hostname)
)
  throw Error("HTTPS required");
const samples = z
  .array(
    z.object({
      id: z.number(),
      profile: evalTokenRequestSchema.extend({
        budget: z.number().default(600),
      }),
      text: z.string(),
    }),
  )
  .length(40)
  .parse(JSON.parse(readFileSync("dataset/intents.json", "utf8")));
const first = z.coerce
  .number()
  .int()
  .min(1)
  .max(25)
  .parse(process.argv[3] ?? 1);
for (const { id, profile, text } of samples.slice(first - 1, 25)) {
  let token = "";
  async function api(path: string, body?: unknown) {
    const response = await fetch(url.origin + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(100000),
      redirect: "error",
    });
    if (!response.ok) throw Error(path + " HTTP " + response.status);
    return response;
  }
  try {
    token = z
      .strictObject({ token: z.string().min(20) })
      .parse(await (await api("eval/token", profile)).json()).token;
    const conversationId = z
      .object({ id: z.string().uuid() })
      .parse(await (await api("genie/conversations", {})).json()).id;
    const start = Date.now();
    const res = await api("genie/chat", {
      conversationId,
      clientMessageId: randomUUID(),
      message: text,
    });
    const raw = await res.text();
    const ms = Date.now() - start;
    if (
      !res.headers.get("content-type")?.includes("text/event-stream") ||
      raw.includes(token)
    )
      throw Error("Invalid stream");
    const events = raw
      .trim()
      .split(/\r?\n\r?\n/)
      .map((block) => {
        const [key, name, payload] = block.split(/\r?\n/);
        return genieEventSchema.parse({
          id: key?.slice(4),
          event: name?.slice(7),
          data: JSON.parse(payload?.slice(6) ?? "null"),
        });
      });
    const u = events.find((e) => e.event === "usage")?.data;
    const error = events.find((e) => e.event === "error")?.data;
    const orders = z
      .object({ total: z.number() })
      .parse(await (await api("orders")).json()).total;
    const reply = events
      .filter((e) => e.event === "text_delta")
      .map((e) => e.data.delta)
      .join("");
    console.log(
      JSON.stringify({
        id,
        ms,
        model: u?.model,
        requests: u?.inferenceRequests,
        input: u?.inputTokens,
        output: u?.outputTokens,
        thoughts: u?.thoughtTokens,
        cached: u?.cachedTokens,
        total: u?.totalTokens,
        tools: events
          .filter((e) => e.event === "tool_call")
          .map((e) => e.data.toolName),
        cards: events
          .find((e) => e.event === "recommendations")
          ?.data.items.map((d) => [d.id, d.pricePaise, d.estimatedEtaMinutes]),
        proposal: events.some((e) => e.event === "action_proposed"),
        preview: events.some((e) => e.event === "order_preview"),
        orders,
        error: error?.code,
        status: error?.providerStatus,
        category: error?.category,
        reply,
      }),
    );
    if (
      orders ||
      error?.providerStatus === 429 ||
      error?.code === "GENIE_RATE_LIMITED"
    )
      break;
  } catch (err) {
    console.log(
      JSON.stringify({
        id,
        error: err instanceof Error ? err.name : "request failed",
      }),
    );
    process.exitCode = 1;
    break;
  }
  await delay(6000);
}
