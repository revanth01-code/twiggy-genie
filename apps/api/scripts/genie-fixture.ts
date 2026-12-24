import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../src/config/prisma.js";
import { GenieMcpClient } from "../src/genie/mcp-client.js";

export const base = "http://127.0.0.1:" + (process.env.PORT ?? 4000);
export function check(ok: unknown, label: string): asserts ok {
  if (!ok) throw new Error("Check failed: " + label);
}

const dataShape = z.record(z.string(), z.unknown());
export function parseEvents(raw: string) {
  check(!/confirmation_?id|challenge_?id|bearer |gsk_|postgres(?:ql)?:\/\//i.test(raw), "private data exposed");
  const events = raw.trim().split("\n\n").map(block => {
    const [, name = "", body = ""] = block.split("\n");
    check(name?.startsWith("event: ") && body?.startsWith("data: "), "SSE framing");
    return { event: name.slice(7), data: dataShape.parse(JSON.parse(body.slice(6))) };
  });
  const data = (event: string) => events.find(e => e.event === event)?.data;
  return { data, events, error: data("error")?.code,
    text: events.filter(e => e.event === "text_delta").map(e => e.data.delta).join(""),
    calls: events.filter(e => e.event === "tool_call").map(e => e.data.toolName) };
}

export async function fixture(budget = 600, diet = "veg", city="Bengaluru", allergens:string[]=["peanut"]) {
  const headers = { "content-type": "application/json", authorization: "" };
  async function request(path: string, body?: unknown, method?: "DELETE" | "PATCH") {
    return fetch(base + "/api/" + path, {
      headers: body === undefined ? { authorization: headers.authorization } : headers, method,
      ...(body === undefined ? {} : { method: method??"POST", body: JSON.stringify(body) }) });
  }
  async function json(path: string, body?: unknown) {
    const response = await request(path, body);
    check(response.ok, path + " HTTP " + response.status);
    return dataShape.parse(await response.json());
  }
  const token = z.string().min(1).parse((await json("eval/token", {
    diet, allergens, city, budget
  })).token);
  headers.authorization = "Bearer " + token;
  const userId = z.object({ id: z.string().uuid() }).parse((await json("auth/me")).user).id;
  const id = z.string().uuid().parse((await json("genie/conversations", {})).id);
  const mcp = new GenieMcpClient(token);
  await mcp.connect();
  const send = (message: string, clientMessageId: string = randomUUID(), conversationId = id) =>
    request("genie/chat", { conversationId, message, clientMessageId });
  async function chat(message: string, key?: string, conversationId?: string) {
    const response = await send(message, key, conversationId);
    check(response.ok && response.headers.get("content-type")?.includes("text/event-stream"), "chat SSE");
    const raw = await response.text();
    check(!raw.includes(token), "credential isolation");
    return parseEvents(raw);
  }
  async function tool(name: string, args: Record<string, unknown> = {}) {
    const result = await mcp.callTool(name, args);
    check(!result.isError, name);
    return dataShape.parse(result.structuredContent);
  }
  return { id, userId, chat, send, tool, request, json, mcp,
    orders: () => prisma.order.count({ where: { userId } }),
    state: () => prisma.genieConversation.findUniqueOrThrow({ where: { id } }),
    cart: async () => z.object({
      items: z.array(z.object({ dishId: z.string(), quantity: z.number() })),
      totalPaise: z.number(), estimatedEtaMinutes: z.number().nullable(),
      constraints: dataShape
    }).parse((await tool("view_cart")).cart)
  };
}

export async function verifyLive() {
  for (const path of ["health", "ready"]) check((await fetch(base + "/api/" + path)).ok, path);
  const f = await fixture();
  try {
    const names = (await f.mcp.listTools()).tools.map(t => t.name);
    for (const name of ["search_restaurants", "get_menu", "add_to_cart", "update_cart", "set_order_constraints",
      "preview_order", "view_cart", "track_order", "cancel_order", "place_order"]) check(names.includes(name), name);
    let version: unknown;
    for (const [i, message] of [
      "Order one spicy vegetarian Mysore Masala Dosa from R085, no peanuts, under Rs 600, within 30 minutes. Pick the cheapest eligible one.",
      "Make it two.",
      "Yes, place the order."
    ].entries()) {
      const turn = await f.chat(message);
      const cart = await f.cart();
      const orders = await f.orders();
      check(!/[A-Za-z0-9_-]{32,}/.test(turn.text), "redact opaque values");
      console.log(JSON.stringify({ message, reply: turn.text, tools: turn.calls, usage: turn.data("usage"), error: turn.error, cart, orders }));
      check(!turn.error && turn.data("message_start") && turn.data("message_end"), "live turn " + (i+1));
      check(orders === (i === 2 ? 1 : 0), "order count");
      if (i < 2) {
        check(Number(turn.data("usage")?.inputTokens) > 0, "real inference");
        check(cart.items.length === 1 && cart.items[0]?.dishId === "D2114" && cart.items[0].quantity === i+1 &&
          cart.totalPaise === 27200*(i+1) && cart.estimatedEtaMinutes === 19, "authoritative cart");
        const preview = dataShape.parse(turn.data("order_preview")?.preview);
        check(preview.totalPaise === cart.totalPaise && preview.estimatedEtaMinutes === cart.estimatedEtaMinutes, "preview");
        const next = turn.data("confirmation_required")?.previewVersion;
        check(next && version !== next && (await f.state()).pendingApprovalStage === "NORMAL", "fresh pending approval");
        version = next;
      } else {
        const id = z.object({ id: z.string().uuid() }).parse(turn.data("order_placed")?.order).id;
        check(await prisma.order.count({ where: { userId: f.userId, id, totalPaise: 54400 } }) === 1, "ownership");
        for (let n = 0; n < 10; n++) {
          const tracked = dataShape.parse((await f.tool("track_order", { order_id: id })).order);
          if (tracked.status !== "PLACED") {
            check(["ACCEPTED","PREPARING","OUT_FOR_DELIVERY","DELIVERED"].includes(String(tracked.status)), "transition");
            console.log("Tracked", tracked.status);
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        throw new Error("Check failed: simulator");
      }
    }
  } finally { await f.mcp.close(); }
}
