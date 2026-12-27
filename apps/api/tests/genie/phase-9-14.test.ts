import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ServerResponse, IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { z } from "zod";
import { runGenieTurn } from "../../src/genie/genie.service.js";
import { MUTATING_TOOLS } from "../../src/genie/tool-loop.js";
import { Discovery, verifiedNumbers } from "../../src/genie/discovery.js";

const state = vi.hoisted(() => ({
  call: vi.fn(),
  find: vi.fn(),
  connect: vi.fn(),
  persist: vi.fn(),
  preview: vi.fn(),
  deliveries: vi.fn(),
  dishes: vi.fn(),
}));
vi.mock("../../src/config/prisma.js", () => ({
  prisma: {
    order: { findMany: state.deliveries },
    dish: { findMany: state.dishes },
    genieConversation: { findFirstOrThrow: state.find, update: vi.fn() },
  },
}));
vi.mock("../../src/genie/mcp-client.js", () => ({
  GenieMcpClient: class {
    connect = state.connect;
    callTool = state.call;
    close = vi.fn();
  },
}));
vi.mock("../../src/genie/conversation.service.js", () => ({
  persistAssistantMessage: state.persist,
}));
vi.mock(
  "../../src/genie/confirmation-controller.js",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/genie/confirmation-controller.js")
    >()),
    registerPreview: state.preview,
  }),
);

const user = {
  id: "owner",
  city: "Hyderabad",
  latitude: null,
  longitude: null,
  address: "Private Road",
  profileVersion: 2,
  allergens: [],
  diet: "veg" as const,
  defaultBudgetPaise: 80000,
};
const restaurant = {
  id: "R085",
  name: "Branch",
  isOpen: true,
  city: user.city,
};
const dish = {
  id: "D2114",
  name: "Dish",
  pricePaise: 27200,
  eligibility: "eligible",
  estimatedEtaMinutes: 19,
};
const cart = {
  id: "cart",
  restaurant,
  version: 2,
  items: [
    {
      dishId: dish.id,
      name: dish.name,
      quantity: 1,
      unitPricePaise: 27200,
      subtotalPaise: 27200,
    },
  ],
  totalPaise: 27200,
  estimatedEtaMinutes: 19,
  effectiveBudgetPaise: 80000,
  estimatedLocationUsed: true,
  eligibilityIssues: [],
  constraints: {},
};
const order = {
  id: "00000000-0000-4000-8000-000000000001",
  status: "PLACED",
  totalPaise: 27200,
};
const success = (data: object) => ({
  structuredContent: { success: true, ...data },
});
const menu = {
  restaurant: { ...restaurant, cuisine: "Indian", openHours: "daily" },
  items: [
    {
      ...dish,
      restaurantId: restaurant.id,
      vegType: "veg",
      jainFriendly: false,
      spiceLevel: 2,
      allergens: [],
      prepMinutes: 8,
      rating: 4,
    },
  ],
  page: 1,
  total: 1,
  limit: 25,
  estimatedLocationUsed: true,
};
const fetchMock = vi.fn();
it("repairs a fabricated empty selection once with a message-only schema", async () => {
  state.call.mockResolvedValueOnce(
    success({
      items: [],
      page: 1,
      limit: 3,
      total: 0,
      estimatedLocationUsed: true,
      emptyReason: "NO_OPEN_BRANCH_IN_SCOPE",
    }),
  );
  tool("search_restaurants", {
    query: "spicy",
    cuisine: "north indian",
    min_spice_level: 3,
  });
  tool("recommend_dishes", { dish_ids: ["D9999"], message: "Invalid" });
  tool("recommend_dishes", { message: "Which other cuisine would you like?" });
  const r = await turn();
  expect(r.event("error")).toBeUndefined();
  expect(r.event("recommendations")).toBeUndefined();
  expect(r.content).toBe("Which other cuisine would you like?");
  expect(state.call).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[1]?.[1].body).not.toContain("dish_ids");
  expect(fetchMock.mock.calls[2]?.[1].body).toContain("INVALID_SELECTION");
});
it("keeps omitted search limits across an empty turn without reusing candidates", async () => {
  state.call.mockResolvedValue(
    success({
      items: [],
      page: 1,
      limit: 3,
      total: 0,
      estimatedLocationUsed: true,
      emptyReason: "NO_ELIGIBLE_DISH",
    }),
  );
  tool("search_restaurants", {
    min_spice_level: 3,
    max_price: 250,
    diet: "veg",
    excluded_allergens: ["peanut"],
  });
  tool("recommend_dishes", { message: "No results." });
  await turn();
  tool("search_restaurants", { cuisine: "biryani" });
  tool("recommend_dishes", { message: "No results." });
  expect((await turn()).event("error")).toBeUndefined();
  expect(state.call.mock.calls[1]?.[1]).toMatchObject({
    min_spice_level: 3,
    max_price: 250,
    diet: "veg",
    excluded_allergens: ["peanut"],
  });
});
it("limits repeated invalid selections without publishing model text or stale IDs", async () => {
  tool("get_menu", { restaurant_id: restaurant.id });
  tool("recommend_dishes", { dish_ids: ["D9999"], message: "fake" });
  tool("recommend_dishes", { dish_ids: [dish.id], message: "fake D9999" });
  const r = await turn();
  expect(r.event("error")).toBeUndefined();
  expect(r.event("recommendations")).toBeUndefined();
  expect(r.content).not.toMatch(/fake|D9999/);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
it("only corrects literal names with catalogue labels, retaining every other filter", async () => {
  const d = new Discovery(user.city);
  const call = vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    emptyReason: "NO_LITERAL_MATCH",
    refinementNames: ["Paneer Biryani"],
  });
  const filters = {
    city: user.city,
    cuisine: "biryani",
    min_rating: 4,
    sort: "price",
    max_eta: 40,
    excluded_allergens: ["peanut"],
    min_spice_level: 3,
    max_spice_level: 4,
    diet: "veg",
    max_price: 250,
  };
  const miss = await d.search(call, "search_restaurants", {
    ...filters,
    query: "paner biryni",
  });
  expect(miss).toMatchObject({ alternatives: { "0": "Paneer Biryani" } });
  const refine = d.refinement(call);
  expect(refine.enabled?.()).toBe(true);
  expect(
    refine.inputSchema.safeParse({ key: "0", max_price: 300 }).success,
  ).toBe(false);
  expect(refine.inputSchema.safeParse({ key: "1" }).success).toBe(false);
  await refine.execute({ key: "0" });
  expect(call).toHaveBeenLastCalledWith(
    "search_restaurants",
    expect.objectContaining({
      ...filters,
      query: "paneer biryani",
      open_only: true,
      match: "dish",
    }),
  );
  expect(refine.enabled?.()).toBe(false);
  expect(call).toHaveBeenCalledTimes(2);
});
it("canonicalizes searches and retains strict filters across menu reads", async () => {
  const d = new Discovery(user.city);
  const call = vi.fn().mockResolvedValue({ items: [], total: 0 });
  await d.search(call, "search_restaurants", {
    query: " Sweet ",
    min_spice_level: 3,
    max_price: 250,
  });
  expect(call).toHaveBeenCalledWith(
    "search_restaurants",
    expect.objectContaining({ match: "dish", query: "sweet" }),
  );
  const result = await d.search(call, "get_menu", {
    restaurant_id: restaurant.id,
    max_price: 600,
    min_spice_level: 1,
  });
  expect(result).toEqual({ total: 0, results: [] });
  expect(call).toHaveBeenLastCalledWith(
    "get_menu",
    expect.objectContaining({
      min_spice_level: 3,
      max_price: 250,
      include_ineligible: false,
    }),
  );
  expect(
    await d.search(call, "get_menu", {
      restaurant_id: restaurant.id,
      page: 1,
      limit: 6,
    }),
  ).toEqual({ repeat: true, usePreviousResult: true });
  expect(call).toHaveBeenCalledTimes(2);
});
it("does not send a repeated result or drop Gemini signatures", async () => {
  tool("get_menu", { restaurant_id: restaurant.id });
  tool("get_menu", { restaurant_id: restaurant.id, page: 1 });
  tool("recommend_dishes", {
    dish_ids: [dish.id],
    message: "These choices fit your preferences.",
  });
  expect((await turn()).event("recommendations")).toBeDefined();
  expect(state.call).toHaveBeenCalledTimes(1);
  const body = String(fetchMock.mock.calls[2]?.[1].body);
  expect(body.match(/thoughtSignature/g)).toHaveLength(2);
  expect(body.match(/functionResponse/g)).toHaveLength(2);
  const payload = z
    .object({ contents: z.array(z.unknown()), tools: z.array(z.unknown()) })
    .parse(JSON.parse(body));
  expect(JSON.stringify(payload.contents).match(/"D2114"/g)).toHaveLength(1);
  expect(JSON.stringify(payload.tools)).toContain('"enum":["D2114"]');
  expect(body).not.toContain("eligibleDishSummaries");
});
function step(parts: unknown[]) {
  fetchMock.mockResolvedValueOnce(
    Response.json({
      candidates: [{ content: { parts } }],
      usageMetadata: {
        promptTokenCount: 100,
        candidatesTokenCount: 10,
        totalTokenCount: 115,
        thoughtsTokenCount: 5,
      },
    }),
  );
}
function tool(name: string, args: object) {
  if (name === "search_restaurants" || name === "get_menu")
    args = { excluded_allergens: [], ...args };
  step([{ functionCall: { name, args }, thoughtSignature: "opaque" }]);
}
let history: { role: string; content: string; structuredEvents: unknown }[] =
  [];
async function turn(
  actionId?: string,
  selection?: { dishId: string; source: string },
  message = "test Private Road",
) {
  history.unshift({
    role: "USER",
    content: message,
    structuredEvents: [],
  });
  state.find.mockResolvedValue({
    messages: history,
    pendingApprovalStage: "NONE",
  });
  const response = new ServerResponse(new IncomingMessage(new Socket()));
  vi.spyOn(response, "write").mockReturnValue(true);
  await runGenieTurn({
    user,
    response,
    conversationId: "conversation",
    clientMessageId: "turn",
    message,
    actionId,
    selection,
    bearerToken: "",
    abortSignal: AbortSignal.timeout(5000),
  });
  const row = state.persist.mock.calls.at(-1);
  const content = z.string().parse(row?.[2]);
  const events = z
    .array(z.object({ event: z.string(), data: z.record(z.unknown()) }))
    .parse(row?.[4]);
  history.unshift({ role: "ASSISTANT", content, structuredEvents: events });
  return {
    content,
    event: (name: string) => events.find((e) => e.event === name)?.data,
  };
}
beforeEach(() => {
  history = [];
  vi.stubEnv("ENABLE_GENIE", "true");
  vi.stubEnv("GENIE_SIMPLE_AGENT", "true");
  vi.stubEnv("GEMINI_API_KEY", "fixture");
  vi.stubGlobal("fetch", fetchMock);
  state.call.mockImplementation(async (name: string) => {
    if (name === "get_menu") return success(menu);
    if (name === "track_order") return success({ order });
    if (name === "cancel_order")
      return success({ order: { ...order, status: "CANCELLED" } });
    return success({ cart });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it.each([
  ["add_to_cart", { dish_id: dish.id, quantity: 1 }],
  ["update_cart", { operation: "set_quantity", dish_id: dish.id, quantity: 2 }],
  ["set_order_constraints", { max_total: 400 }],
  ["cancel_order", { order_id: order.id }],
] as const)("requires one explicit approval for %s", async (name, args) => {
  tool(name, args);
  const proposed = await turn();
  expect(state.call.mock.calls.some((c) => c[0] === name)).toBe(false);
  const id = z
    .string()
    .uuid()
    .parse(proposed.event("action_proposed")?.actionId);
  const result = await turn(id);
  expect(result.content).toContain(
    name === "cancel_order" ? "CANCELLED" : "₹272",
  );
  expect(state.call).toHaveBeenCalledWith(
    name,
    name === "cancel_order" ? args : { ...args, expected_version: 2 },
  );
  expect((await turn(id)).event("error")?.code).toBe("ACTION_REJECTED");
  expect(state.call.mock.calls.filter((c) => c[0] === name)).toHaveLength(1);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("rejects changed cart, fabricated approvals and untrusted selection", async () => {
  tool("update_cart", { operation: "clear" });
  const id = z
    .string()
    .parse((await turn()).event("action_proposed")?.actionId);
  state.call.mockResolvedValueOnce(success({ cart: { ...cart, version: 3 } }));
  expect((await turn(id)).event("error")).toBeDefined();
  expect((await turn(order.id)).event("error")).toBeDefined();
  expect(
    (await turn(undefined, { dishId: dish.id, source: "stale" })).event(
      "error",
    ),
  ).toBeDefined();
  expect(state.call.mock.calls.every((c) => c[0] === "view_cart")).toBe(true);
});
it.each([
  { dish_id: "D9999", quantity: 1 },
  { dish_id: dish.id, quantity: 21 },
  { dish_id: dish.id, quantity: 3 },
])("rejects invalid or over-budget adds", async (args) => {
  tool("add_to_cart", args);
  expect((await turn()).event("error")).toBeDefined();
  expect(state.call.mock.calls.some((c) => c[0] === "add_to_cart")).toBe(false);
});
it("ends preview locally and keeps private fields out of subsequent requests", async () => {
  expect(MUTATING_TOOLS.has("preview_order")).toBe(true);
  state.preview.mockResolvedValue({
    ...cart,
    previewVersion: order.id,
    deliveryAddress: user.address,
  });
  state.call.mockResolvedValueOnce(
    success({
      preview: {
        confirmation_id: "private-fixture",
        deliveryAddress: user.address,
      },
    }),
  );
  tool("preview_order", {});
  expect((await turn()).event("order_preview")).toBeDefined();
  step([{ text: "ok" }]);
  await turn();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const [, init] of fetchMock.mock.calls)
    expect(init.body).not.toMatch(
      /Private Road|private-fixture|confirmation_id/,
    );
});

it("uses only selected menu rows for prose and cards and carries the source to the next turn", async () => {
  tool("get_menu", { restaurant_id: restaurant.id });
  tool("recommend_dishes", {
    dish_ids: [dish.id],
    message: "These choices fit your preferences.",
  });
  const r = await turn();
  expect(r.content).toContain("Dish · ₹272 at Branch (D2114)");
  expect(r.content).toBe(
    "These choices fit your preferences.\nDish · ₹272 at Branch (D2114)",
  );
  expect(r.event("recommendations")?.items).toEqual([
    expect.objectContaining({ id: dish.id, pricePaise: 27200 }),
  ]);
  step([{ text: "ok" }]);
  await turn(undefined, { source: "turn", dishId: dish.id });
  expect(fetchMock.mock.calls[2]?.[1].body).toContain("selected");
  expect(
    String(fetchMock.mock.calls[2]?.[1].body).match(/D2114/g),
  ).toHaveLength(2);
});
it.each(["empty", "invalid", "no selection", "duplicate"])(
  "publishes no stale cards on %s",
  async (mode) => {
    tool("get_menu", { restaurant_id: restaurant.id });
    if (mode === "empty") {
      state.call
        .mockResolvedValueOnce(success(menu))
        .mockResolvedValueOnce(success({ ...menu, items: [], total: 0 }));
      tool("get_menu", { restaurant_id: restaurant.id, query: "missing" });
    }
    if (mode === "no selection" || mode === "empty")
      step([{ text: "No matches" }]);
    else
      tool("recommend_dishes", {
        message: "Unverified choice",
        dish_ids: mode === "invalid" ? ["D9999"] : [dish.id, dish.id],
      });
    if (mode === "duplicate" || mode === "invalid")
      tool("recommend_dishes", {
        dish_ids: [],
        message: "Which option would you prefer?",
      });
    const turnResult = await turn();
    expect(turnResult.event("recommendations")).toBeUndefined();
    if (mode === "duplicate" || mode === "invalid")
      expect(turnResult.event("error")).toBeUndefined();
  },
);

it("skips MCP for plain text, budgets history and accounts for thoughts", async () => {
  history = Array.from({ length: 18 }, (_, i) => ({
    role: i % 2 ? "USER" : "ASSISTANT",
    content: "x".repeat(600),
    structuredEvents: [],
  }));
  step([{ text: "hello" }]);
  const r = await turn();
  expect(state.connect).not.toHaveBeenCalled();
  expect(r.event("usage")).toMatchObject({
    inputTokens: 100,
    outputTokens: 10,
    totalTokens: 115,
    thoughtTokens: 5,
    inferenceRequests: 1,
    attempts: [{ attempt: 1, step: 1 }],
  });
  expect(
    JSON.parse(fetchMock.mock.calls[0]?.[1].body).contents.length,
  ).toBeLessThanOrEqual(5);
});
it("retains measured usage after tool failure, unknown if metadata absent", async () => {
  tool("place_order", {});
  const r = await turn();
  expect(r.event("usage")?.totalTokens).toBe(115);
  expect(state.call).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(
    Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
  );
  expect((await turn()).event("usage")?.totalTokens).toBeUndefined();
});

it("requires a single verified final choice even when there are no matches", async () => {
  state.call.mockResolvedValueOnce(
    success({
      items: [],
      total: 0,
      page: 1,
      limit: 3,
      estimatedLocationUsed: true,
    }),
  );
  tool("search_restaurants", { cuisine: "Desserts" });
  tool("recommend_dishes", {
    message: "No matches in the selected city.",
  });
  const r = await turn();
  expect(r.content).toBe("No matches in the selected city.");
  expect(r.event("recommendations")).toBeUndefined();
  expect(r.event("error")).toBeUndefined();
  const request = z
    .object({
      toolConfig: z.object({
        functionCallingConfig: z.object({ mode: z.literal("ANY") }),
      }),
      tools: z.array(
        z.object({
          functionDeclarations: z.array(z.object({ name: z.string() })),
        }),
      ),
    })
    .parse(JSON.parse(fetchMock.mock.calls[1]?.[1].body));
  expect(request.tools[0]?.functionDeclarations).toEqual([
    { name: "recommend_dishes" },
  ]);
});
it("blocks attempts to widen an empty result into unrelated records", async () => {
  state.call.mockResolvedValueOnce(
    success({
      items: [],
      total: 0,
      page: 1,
      limit: 3,
      estimatedLocationUsed: true,
    }),
  );
  tool("search_restaurants", { cuisine: "Desserts" });
  tool("search_restaurants", {});
  const r = await turn();
  expect(state.call).toHaveBeenCalledTimes(1);
  expect(r.event("recommendations")).toBeUndefined();
  expect(r.event("error")?.code).toBe("INVALID_TOOL_ARGUMENTS");
});
it("rejects expired proposals, changed profiles and mixed approval requests", async () => {
  const { chatInputSchema } = await vi.importActual<
    typeof import("../../src/genie/conversation.service.js")
  >("../../src/genie/conversation.service.js");
  const request = {
    actionId: order.id,
    clientMessageId: "a",
    conversationId: order.id,
  };
  expect(chatInputSchema.safeParse(request).success).toBe(true);
  expect(chatInputSchema.safeParse({ ...request, message: "no" }).success).toBe(
    false,
  );
  expect(
    chatInputSchema.safeParse({
      ...request,
      selection: { source: "a", dishId: dish.id },
    }).success,
  ).toBe(false);
  for (const change of [{ expiresAt: 0 }, { profileVersion: 99 }]) {
    tool("update_cart", { operation: "clear" });
    const p = (await turn()).event("action_proposed")!;
    Object.assign(p, change);
    expect((await turn(String(p.actionId))).event("error")?.code).toBe(
      "ACTION_REJECTED",
    );
  }
  expect(state.call.mock.calls.every((c) => c[0] === "view_cart")).toBe(true);
});
it("projects cart data and never forwards unknown MCP fields", async () => {
  state.call.mockResolvedValueOnce(
    success({
      cart: { ...cart, deliveryAddress: "never forward" },
      confirmation_id: "never forward",
    }),
  );
  tool("view_cart", {});
  step([{ text: "ok" }]);
  await turn();
  expect(fetchMock.mock.calls[1]?.[1].body).not.toContain("never forward");
});
it("records retry status, sleep, and individual successful usage", async () => {
  fetchMock.mockResolvedValueOnce(
    new Response("", { status: 503, headers: { "retry-after": "0" } }),
  );
  step([{ text: "ok" }]);
  const r = await turn();
  expect(r.event("usage")).toMatchObject({
    totalTokens: 115,
    inferenceRequests: 2,
    attempts: [{ status: 503, attempt: 1 }, { attempt: 2 }],
  });
  expect(
    z
      .array(z.object({ retryMs: z.number() }))
      .parse(r.event("usage")?.attempts)[0]?.retryMs,
  ).toBeGreaterThan(0);
});

it("keeps a verified reference over a clarification without exposing approval state", async () => {
  tool("get_menu", { restaurant_id: restaurant.id, max_price: 350 });
  tool("recommend_dishes", {
    dish_ids: [dish.id],
    message: "Here are your choices.",
  });
  await turn();
  step([{ text: "How many portions?" }]);
  await turn();
  tool("add_to_cart", { dish_id: dish.id, quantity: 1 });
  const result = await turn(undefined, { source: "turn", dishId: dish.id });
  expect(result.event("action_proposed")).toBeUndefined();
  expect(result.event("error")?.code).toBe("ACTION_REJECTED");
  expect(state.call).toHaveBeenLastCalledWith(
    "get_menu",
    expect.objectContaining({ max_price: 350 }),
  );
  expect(fetchMock.mock.calls.at(-1)?.[1].body).toContain(dish.id);
});
it("scopes new searches, continuations and corrections without changing MCP arguments", async () => {
  state.call.mockResolvedValue(
    success({
      items: [],
      page: 1,
      limit: 3,
      total: 0,
      estimatedLocationUsed: true,
      emptyReason: "NO_ELIGIBLE_DISH",
    }),
  );
  for (const args of [
    { min_spice_level: 4, max_price: 250, excluded_allergens: ["dairy"] },
    { scope: "continue", max_price: 500 },
    { scope: "correct", max_price: 400, max_spice_level: 2 },
    { scope: "new", cuisine: "Desserts" },
  ]) {
    tool("search_restaurants", args);
    tool("recommend_dishes", { message: "Could you clarify?" });
    expect((await turn()).event("error")).toBeUndefined();
  }
  const reads = state.call.mock.calls.map((c) => c[1]);
  expect(reads[1]).toMatchObject({
    max_price: 250,
    min_spice_level: 4,
    excluded_allergens: ["dairy"],
  });
  expect(reads[2]).toMatchObject({
    max_price: 400,
    max_spice_level: 2,
    excluded_allergens: ["dairy"],
  });
  expect(reads[2]).not.toHaveProperty("min_spice_level");
  expect(reads[3]).toMatchObject({ cuisine: "desserts" });
  for (const key of ["max_price", "max_spice_level", "excluded_allergens"])
    expect(reads[3]).not.toHaveProperty(key);
  for (const read of reads) expect(read).not.toHaveProperty("scope");
});
it("exposes the same safe proposal fields over SSE and stored history", async () => {
  const { publicActionSchema } = await import("@twiggy/shared");
  const { publicEvents } = await vi.importActual<
    typeof import("../../src/genie/conversation.service.js")
  >("../../src/genie/conversation.service.js");
  const data = {
    actionId: order.id,
    expiresAt: 1,
    name: "add_to_cart",
    version: 1,
    profileVersion: 2,
    limits: { max_total: 300 },
    args: { dish_id: dish.id, quantity: 2, confirmation_id: "secret" },
  };
  const safe = publicActionSchema.parse(data);
  expect(safe).toEqual({
    actionId: order.id,
    expiresAt: 1,
    name: "add_to_cart",
    args: { dish_id: dish.id, quantity: 2 },
  });
  const event = { event: "action_proposed", data };
  expect(publicEvents([event])).toEqual([{ event: event.event, data: safe }]);
  expect(data.profileVersion).toBe(2);
});

it("recovers malformed function output before any dispatch", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json({
      candidates: [{ finishReason: "MALFORMED_FUNCTION_CALL" }],
    }),
  );
  step([{ text: "What would you like to explore?" }]);
  const r = await turn();
  expect(r.event("error")).toBeUndefined();
  expect(r.content).toBe("What would you like to explore?");
  expect(state.call).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it("rejects a malformed batch before dispatching its first sibling", async () => {
  step([
    { functionCall: { name: "preview_order", args: {} } },
    { functionCall: { name: "get_menu", args: { restaurant_id: "bad" } } },
  ]);
  step([{ text: "Which restaurant?" }]);
  const r = await turn();
  expect(r.content).toBe("Which restaurant?");
  expect(state.call).not.toHaveBeenCalled();
});
it.each([{ ids: [] }, { ids: [dish.id] }])(
  "rechecks empty choices and ungrounded facts once",
  async ({ ids }) => {
    tool("get_menu", { restaurant_id: restaurant.id });
    tool("recommend_dishes", {
      dish_ids: ids,
      message: ids.length
        ? "Costs INR 999, arrives in 3 minutes."
        : "Found something.",
    });
    tool("recommend_dishes", {
      dish_ids: [dish.id],
      message: "Here is a match.",
    });
    const r = await turn();
    expect(r.event("recommendations")?.items).toHaveLength(1);
    expect(r.content).not.toMatch(/999|3 minutes/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  },
);
it("allows menu inspection then a grounded proposal without executing a write", async () => {
  const branch = {
    ...restaurant,
    cuisine: "Indian",
    rating: 4,
    priceBand: 2,
    distanceKm: 1,
    minimumEligibleDishPricePaise: 27200,
    estimatedFastestEligibleEtaMinutes: 19,
    eligibleDishCount: 1,
    matchedBy: "dish",
    eligibleDishSummaries: menu.items,
  };
  state.call.mockResolvedValueOnce(
    success({
      items: [branch],
      total: 1,
      page: 1,
      limit: 3,
      estimatedLocationUsed: true,
    }),
  );
  tool("search_restaurants", { query: "dosa", max_price: 600 });
  tool("get_menu", { restaurant_id: restaurant.id });
  tool("add_to_cart", { dish_id: dish.id, quantity: 1 });
  const r = await turn();
  expect(r.event("error")).toBeUndefined();
  expect(r.event("action_proposed")?.name).toBe("add_to_cart");
  expect(state.call.mock.calls.some((c) => c[0] === "add_to_cart")).toBe(false);
  expect(state.call.mock.calls[1]?.[1]).toMatchObject({
    restaurant_id: restaurant.id,
    max_price: 600,
  });
});
it("retries unsupported catalogue claims in direct replies without forwarding them", async () => {
  step([{ text: "D9999 for INR 900." }]);
  step([{ text: "What is your preferred cuisine?" }]);
  const r = await turn();
  expect(r.content).toBe("What is your preferred cuisine?");
  expect(state.call).not.toHaveBeenCalled();
});

it("grounds a numeric single-dish explanation in the current record", async () => {
  tool("get_menu", { restaurant_id: restaurant.id });
  tool("recommend_dishes", {
    dish_ids: [dish.id],
    message: "This one costs INR 272 and arrives in 19 minutes.",
  });
  const r = await turn();
  expect(r.event("recommendations")?.items).toHaveLength(1);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it("keeps verified choices and discards repeated fabricated pricing", async () => {
  tool("get_menu", { restaurant_id: restaurant.id });
  for (let n = 0; n < 2; n++)
    tool("recommend_dishes", { dish_ids: [dish.id], message: "Only INR 999." });
  const r = await turn();
  expect(r.event("recommendations")?.items).toHaveLength(1);
  expect(r.content).not.toMatch(/999|0 selected/);
  expect(r.content).toContain("272");
});

it("keeps a safe second sentence if a repeated price claim cannot be verified", async () => {
  tool("get_menu", { restaurant_id: restaurant.id });
  for (let n = 0; n < 2; n++)
    tool("recommend_dishes", {
      dish_ids: [dish.id],
      message: "This costs INR 999. Here is my pick!",
    });
  const r = await turn();
  expect(r.content).toContain("Here is my pick!");
  expect(r.content).not.toContain("999");
  expect(r.event("recommendations")?.items).toHaveLength(1);
});
it("does not treat a cart read as authority for unrelated model prices", async () => {
  tool("view_cart", {});
  step([{ text: "That is INR 999." }]);
  step([{ text: "Your cart total is INR 272." }]);
  expect((await turn()).content).toBe("Your cart total is INR 272.");
  expect(state.call).toHaveBeenCalledTimes(1);
});

it("keeps hard limits on a re-ranked identical catalogue target even when the provider labels it new", async () => {
  const limits = {
    max_total: 300,
    max_eta: 30,
    excluded_allergens: ["peanut"],
  };
  const prior = {
    match: "dish" as const,
    query: "dosa",
    cuisine: "south indian",
  };
  const call = vi.fn().mockResolvedValue({ items: [], total: 0 });
  for (const args of [
    { query: " Dosa ", scope: "new", sort: "eta" },
    { query: "dosa", scope: "correct", max_price: 350 },
    { cuisine: "Desserts", scope: "new" },
  ])
    await new Discovery(user.city, limits, prior).search(
      call,
      "search_restaurants",
      args,
    );
  expect(call.mock.calls[0]?.[1]).toMatchObject({
    max_price: 300,
    max_eta: 30,
    sort: "eta",
    excluded_allergens: ["peanut"],
  });
  expect(call.mock.calls[1]?.[1]).toMatchObject({
    max_price: 350,
    max_eta: 30,
    excluded_allergens: ["peanut"],
  });
  expect(call.mock.calls[2]?.[1]).not.toHaveProperty("max_price");
});

it("grounds an owner's delivered preferences without forwarding snapshots or allowing automatic writes", async () => {
  const delivery = {
    items: [
      {
        originalDishId: dish.id,
        unitPricePaise: 27100,
        dishNameSnapshot: "private-fixture",
      },
    ],
    restaurantNameSnapshot: "private-fixture",
  };
  state.deliveries.mockResolvedValue([delivery, delivery]);
  state.dishes.mockResolvedValue([
    { ...menu.items[0], restaurant: { cuisine: "South Indian" } },
  ]);
  tool("preference_hints", {});
  tool("get_menu", { restaurant_id: restaurant.id });
  tool("recommend_dishes", {
    dish_ids: [dish.id],
    message: "A match for your past choices.",
  });
  const r = await turn();
  expect(r.event("recommendations")?.items).toHaveLength(1);
  expect(state.deliveries).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { userId: "owner", status: "DELIVERED" },
      take: 30,
    }),
  );
  const request = String(fetchMock.mock.calls[1]?.[1].body);
  expect(request).toContain("South Indian");
  expect(request).toContain('"usualSpice":2');
  expect(request).toContain('"typicalUnitINR":271');
  expect(request).not.toMatch(
    /private-fixture|Private Road|add_to_cart|preview_order|update_cart|order_id/,
  );
  expect(state.call.mock.calls.map((c) => c[0])).toEqual(["get_menu"]);
});
it("excludes newly unsafe history and never shares hints between owners", async () => {
  const { preferenceTool } = await import("../../src/genie/preferences.js");
  state.deliveries
    .mockResolvedValueOnce([
      { items: [{ originalDishId: dish.id, unitPricePaise: 25000 }] },
    ])
    .mockResolvedValueOnce([]);
  state.dishes.mockResolvedValue([
    {
      ...menu.items[0],
      allergens: ["dairy"],
      restaurant: { cuisine: "Indian" },
    },
  ]);
  const a = preferenceTool({ ...user, allergens: ["dairy"] }),
    b = preferenceTool({ ...user, id: "other" });
  expect(a.inputSchema.safeParse({ userId: "other" }).success).toBe(false);
  expect(await a.execute({})).toEqual({});
  expect(await a.execute({})).toEqual({});
  expect(await b.execute({})).toEqual({});
  expect(state.deliveries.mock.calls.map((c) => c[0].where.userId)).toEqual([
    "owner",
    "other",
  ]);
  expect(state.dishes).toHaveBeenCalledTimes(1);
});

it("offers meal time only as a soft hint and passes explicit filters unchanged", async () => {
  state.call.mockResolvedValueOnce(
    success({
      items: [],
      page: 1,
      limit: 3,
      total: 0,
      estimatedLocationUsed: true,
      emptyReason: "NO_ELIGIBLE_DISH",
    }),
  );
  tool("search_restaurants", {
    cuisine: "Desserts",
    max_eta: 20,
    max_price: 250,
    excluded_allergens: ["dairy"],
  });
  tool("recommend_dishes", { message: "What would you like to try instead?" });
  await turn();
  expect(fetchMock.mock.calls[0]?.[1].body).toMatch(/Local time \d\d:\d\d IST/);
  expect(state.call.mock.calls[0]?.[1]).toMatchObject({
    open_only: true,
    cuisine: "desserts",
    max_eta: 20,
    max_price: 250,
    excluded_allergens: ["dairy"],
  });
  expect(state.call.mock.calls[0]?.[1]).not.toHaveProperty("meal");
});

it("reports uncertain persistence without replaying the model or commerce", async () => {
  step([{ text: "Ready." }]);
  state.persist.mockRejectedValueOnce(new Error("write failed"));
  const r = await turn();
  expect(r.event("error")).toMatchObject({
    code: "TURN_UNRESOLVED",
    retryableRead: false,
  });
  expect(state.call).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

// Exercise the real Gemini wire adapter and the local MCP boundary with controlled
// function calls. Semantic understanding is checked separately with live inference.
it.each([
  "Show dosa under 350, no peanuts",
  "wan dosa 350 max no peenuts",
  "३५० तक डोसा दिखाओ, मूंगफली नहीं",
  "dosa dikhao 350 tak peanuts nahi",
  "౩౫౦ లోపు దోస కావాలి, వేరుశెనగ వద్దు",
  "dosa kavali 350 lopu peanuts vaddu",
])("keeps Unicode and equivalent canonical filters for %s", async (message) => {
  state.call.mockResolvedValue(
    success({
      items: [],
      page: 1,
      limit: 3,
      total: 0,
      estimatedLocationUsed: true,
      emptyReason: "NO_ELIGIBLE_DISH",
    }),
  );
  tool("search_restaurants", {
    query: "Dosa",
    diet: "veg",
    max_price: 350,
    excluded_allergens: ["peanut"],
  });
  tool("recommend_dishes", { message: "ఇంకేమైనా కావాలా?" });
  const r = await turn(undefined, undefined, message);
  expect(r.content).toBe("ఇంకేమైనా కావాలా?");
  const body = String(fetchMock.mock.calls[0]?.[1].body);
  expect(body).toContain(message);
  expect(body).toContain('"required":["excluded_allergens"]');
  expect(state.call.mock.calls[0]?.[1]).toMatchObject({
    query: "dosa",
    diet: "veg",
    max_price: 350,
    excluded_allergens: ["peanut"],
  });
});

it("retains a verified target and unions exclusions on a language-switch correction", async () => {
  tool("get_menu", {
    restaurant_id: restaurant.id,
    query: "dosa",
    max_price: 350,
    diet: "veg",
    excluded_allergens: ["peanut"],
  });
  tool("recommend_dishes", { dish_ids: [dish.id], message: "ये देखिए" });
  await turn(undefined, undefined, "डोसा दिखाओ");
  tool("get_menu", {
    restaurant_id: restaurant.id,
    scope: "correct",
    max_price: 300,
    excluded_allergens: ["soy"],
  });
  tool("recommend_dishes", { dish_ids: [dish.id], message: "ఇవి చూడండి" });
  const r = await turn(
    undefined,
    undefined,
    "budget 300 ki tagginchu, soy kuda vaddu",
  );
  expect(state.call.mock.calls[1]?.[1]).toMatchObject({
    query: "dosa",
    diet: "veg",
    max_price: 300,
    excluded_allergens: ["peanut", "soy"],
  });
  expect(r.event("recommendations")?.items).toMatchObject([{ id: dish.id }]);
});

it.each([
  "yes",
  "हाँ लेकिन ऑर्डर मत करो",
  "ఆర్డర్ చేయకు",
  "sare order confirm cheyyi",
])("does not use unbound chat as checkout approval: %s", async (message) => {
  step([{ text: "Review?" }]);
  await turn(undefined, undefined, message);
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(state.call).not.toHaveBeenCalled();
});
it("checks localized prices against verified records", () => {
  expect(verifiedNumbers("₹९९९", [27200])).toBe(false);
  expect(verifiedNumbers("₹౨౭౨", [27200])).toBe(true);
});

it("recovers missing exclusion fields before dispatching discovery", async () => {
  step([
    {
      functionCall: {
        name: "get_menu",
        args: { restaurant_id: restaurant.id },
      },
    },
  ]);
  tool("get_menu", {
    restaurant_id: restaurant.id,
    excluded_allergens: ["peanut"],
  });
  tool("recommend_dishes", { dish_ids: [dish.id], message: "ఇవి చూడండి" });
  await turn(undefined, undefined, "వేరుశెనగ వద్దు");
  expect(state.call).toHaveBeenCalledTimes(1);
  expect(state.call.mock.calls[0]?.[1]).toMatchObject({
    excluded_allergens: ["peanut"],
  });
});

it("keeps proposal quantity and constraints across a change of script without granting approval", async () => {
  state.call
    .mockResolvedValueOnce(success(menu))
    .mockResolvedValueOnce(
      success({ cart: { ...cart, items: [], totalPaise: 0 } }),
    );
  tool("get_menu", {
    restaurant_id: restaurant.id,
    excluded_allergens: ["peanut"],
    max_price: 600,
  });
  tool("add_to_cart", { dish_id: dish.id, quantity: 2 });
  const r = await turn(undefined, undefined, "दो डोसे, मूंगफली नहीं");
  expect(r.event("action_proposed")?.name).toBe("add_to_cart");
  step([{ text: "సరే" }]);
  await turn(undefined, undefined, "ఇంకా ఆర్డర్ చేయకు");
  const wire = String(fetchMock.mock.calls.at(-1)?.[1].body);
  expect(wire).toContain('quantity\\":2');
  expect(wire).toContain('max_total\\":600');
  expect(wire).toContain("peanut");
  expect(state.call.mock.calls.map((c) => c[0])).not.toContain("add_to_cart");
});

it("re-reads a delivered meal after switching languages and checks its current menu", async () => {
  const past = {
    id: order.id,
    status: "DELIVERED",
    placedAt: new Date(),
    items: [
      {
        originalDishId: dish.id,
        dishNameSnapshot: dish.name,
        unitPricePaise: 25000,
        quantity: 1,
      },
    ],
  };
  state.deliveries.mockResolvedValue([past]);
  tool("order_history", { limit: 1 });
  step([{ text: "आपका आखिरी खाना" }]);
  await turn(undefined, undefined, "पिछला खाना क्या था?");
  tool("order_history", { order_id: order.id });
  tool("reorder_items", {
    order_id: order.id,
    items: [{ dish_id: dish.id, quantity: 1 }],
    max_total: 600,
    excluded_allergens: ["peanut"],
  });
  const r = await turn(undefined, undefined, "అదే మళ్ళీ కావాలి, peanut వద్దు");
  expect(r.event("action_proposed")?.name).toBe("add_to_cart");
  expect(r.content).toContain("previously ₹250");
  expect(fetchMock.mock.calls[2]?.[1].body).toContain("priorOrderIds");
  expect(state.call.mock.calls.map((c) => c[0])).toEqual([
    "view_cart",
    "get_menu",
  ]);
  expect(state.call.mock.calls[1]?.[1]).toMatchObject({
    excluded_allergens: ["peanut"],
    max_price: 600,
  });
});

it.each(["remove", "clear"])(
  "blocks a model-generated %s on checkout refusal",
  async (operation) => {
    history.unshift({
      role: "ASSISTANT",
      content: "Preview",
      structuredEvents: [{ event: "order_preview", data: { preview: cart } }],
    });
    tool(
      "update_cart",
      operation === "clear" ? { operation } : { operation, dish_id: dish.id },
    );
    step([{ text: "సరే" }]);
    const r = await turn(undefined, undefined, "ఆర్డర్ చేయకు");
    expect(r.content).toBe("సరే");
    expect(r.event("action_proposed")).toBeUndefined();
    expect(state.call).not.toHaveBeenCalled();
  },
);
it("does not offer unrelated eligible names for an unavailable known target", async () => {
  const d = new Discovery(user.city);
  const call = vi.fn().mockResolvedValue({
    items: [], total: 0, emptyReason: "NO_LITERAL_MATCH",
    refinementNames: ["Lemon Rice", "Fruit Custard"],
  });
  await d.search(call, "search_restaurants", {query:"Egg Fried Rice"});
  expect(d.refinement(call).enabled?.()).toBe(false);
  expect(d.canSelect("D0001")).toBe(false);
});

it("bounds unit prices by party size without turning the unit ceiling into a cart limit", async () => {
  const d = new Discovery(user.city, {}, {}, 60000);
  const call = vi.fn().mockResolvedValue({items:[], total:0});
  await d.search(call, "search_restaurants", {portions:3, max_price:750});
  const args = call.mock.calls[0]![1];
  expect(args.max_price).toBe(200);
  expect(args).not.toHaveProperty("portions");
  expect(d.activeLimits.max_total).toBe(750);
});
it.each([
  ["I'm vegetarian now", {diet:"veg"}],
  ["मुझे दूध से एलर्जी है, इसे याद रखो", {allergens:["dairy"]}],
  ["Mera budget ab se 450 rakho", {budget:450}],
  ["నాకు తక్కువ కారం ఇష్టం, గుర్తుంచుకో", {preferred_spice_level:1}],
  ["నా city Hyderabad అని save చెయ్యి", {city:"Hyderabad"}],
] as const)("requires a fresh explicit profile approval for %s",async(message,patch)=>{
  tool("update_my_preferences",patch);
  const proposed=await turn(undefined,undefined,message);
  const id=z.string().uuid().parse(proposed.event("action_proposed")?.actionId);
  expect(state.call).not.toHaveBeenCalled();
  state.call.mockResolvedValueOnce(success({preferences:{city:user.city,diet:user.diet,allergens:[],budget:800,preferred_spice_level:null,preferred_cuisines:[],disliked_ingredients:[],version:3,...patch}}));
  expect((await turn(id)).content).toContain("Preferences saved");
  expect(state.call).toHaveBeenCalledWith("update_my_preferences",{...patch,expected_version:user.profileVersion});
  expect((await turn(id)).event("error")?.code).toBe("ACTION_REJECTED");
  expect(state.call.mock.calls.filter(c=>c[0]==="update_my_preferences")).toHaveLength(1);
});
it("does not propose a weaker diet",async()=>{
  tool("update_my_preferences",{diet:"nonveg"});
  const result=await turn();
  expect(result.event("action_proposed")).toBeUndefined();
  expect(state.call).not.toHaveBeenCalled();
});
it("a superseded preference approval cannot reset stored tastes",async()=>{
  tool("reset_my_preferences",{});
  const proposal=await turn();
  const id=z.string().parse(proposal.event("action_proposed")?.actionId);
  step([{text:"Hello!"}]);
  await turn(undefined,undefined,"Hi");
  expect((await turn(id)).event("error")?.code).toBe("ACTION_REJECTED");
  expect(state.call).not.toHaveBeenCalled();
});
