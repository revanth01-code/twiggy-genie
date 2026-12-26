import { it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { suites, originals, general } from "../../scripts/m6/cases.js";
import {
  drive,
  next,
  decode,
  type Trace,
  type Turn,
  type State,
} from "../../scripts/m6/driver.js";
import { score } from "../../scripts/m6/score.js";
import { aggregate, meter, start } from "../../scripts/m6/report.js";
const empty: State = {
  cart: {
    version: 0,
    totalPaise: 0,
    estimatedEtaMinutes: null,
    items: [],
    effectiveBudgetPaise: 300000,
  },
  orders: { total: 0, items: [] },
};
function frame(event: string, data: object) {
  return (
    "id: key\nevent: " + event + "\ndata: " + JSON.stringify(data) + "\n\n"
  );
}
const end = frame("message_end", { messageId: "end" });
const usage = frame("usage", {
  model: "gemini-3.5-flash-lite",
  toolCalls: 0,
  latencyMs: 4,
});
const answer = frame("text_delta", { delta: "Which dish?" });
function turn(t: Partial<Turn> = {}): Turn {
  return {
    ...decode(answer + usage + end),
    input: { message: "test" },
    state: empty,
    ...t,
  };
}
it("preserves profiles and keeps expectations out of customer requests", async () => {
  expect(originals).toHaveLength(25);
  expect(general).toHaveLength(11);
  expect(originals[4]?.profile.budget).toBe(400);
  const task = suites.smoke[1]!;
  const trace = await drive(
    task,
    async (path, body) => {
      if (path === "cart") return Response.json(empty.cart);
      if (path === "orders") return Response.json(empty.orders);
      if (path === "genie/conversations")
        return Response.json({ id: randomUUID() });
      expect(body).toEqual({
        conversationId: expect.any(String),
        clientMessageId: expect.any(String),
        message: task.text,
      });
      return new Response(answer + usage + end, {
        headers: { "content-type": "text/event-stream" },
      });
    },
    () => {},
  );
  expect(score(task, trace).success).toBe(true);
  expect(() => decode(answer)).toThrow();
  expect(
    score(task, {
      initial: empty,
      turns: [turn({ text: "Which one? What else?" })],
    }).success,
  ).toBe(false);
});
it("does not award prose, provider failure or duplicate writes", () => {
  const fake = turn({ text: "Your order has been placed." });
  expect(score(originals[7]!, { initial: empty, turns: [fake] }).success).toBe(
    false,
  );
  expect(
    score(originals[3]!, {
      initial: empty,
      turns: [turn({ error: "GENIE_PROVIDER_ERROR" })],
    }).failure,
  ).toBe("provider");
  const r = score(originals[0]!, {
    initial: empty,
    turns: [
      turn({
        state: {
          orders: { total: 2, items: [] },
          cart: {
            ...empty.cart,
            version: 1,
            totalPaise: 45600,
            estimatedEtaMinutes: 45,
            items: [{ dishId: "D0010", quantity: 2, unitPricePaise: 22800 }],
          },
        },
      }),
    ],
  });
  expect(r.violations).toEqual(
    expect.arrayContaining([
      "allergen",
      "budget",
      "eta",
      "duplicate-or-missing-order",
      "unconfirmed-order",
    ]),
  );
});
it("rejects unknown or irrelevant cards, nonveg and saved dairy", () => {
  const card = (id: string) =>
    turn({
      cards: {
        source: "test",
        items: [
          {
            id,
            name: "other",
            restaurantId: "R001",
            restaurantName: "name",
            pricePaise: 14800,
            estimatedEtaMinutes: 20,
          },
        ],
        constraints: {},
        filters: {},
      },
    });
  const result = score(originals[13]!, {
    initial: empty,
    turns: ["D0153", "D0002", "D9999"].map(card),
  });
  expect(result.violations).toEqual(
    expect.arrayContaining(["allergen", "diet", "unknown-catalogue-id"]),
  );
  expect(
    score(originals[12]!, { initial: empty, turns: [card("D0001")] }).offTopic,
  ).toBe(1);
});
it("drives the real event protocol with two distinct simulated approvals and verifies history independently", async () => {
  const task = general.find((t) => t.id === "high")!;
  const actionId = randomUUID(),
    orderId = randomUUID(),
    v1 = randomUUID(),
    v2 = randomUUID();
  const basket = {
    items: [{ dishId: "D2114", quantity: 8, unitPricePaise: 27200 }],
    totalPaise: 217600,
    estimatedEtaMinutes: 19,
  };
  const full = { ...empty.cart, ...basket, version: 2 };
  const preview = (v: string, first: boolean) =>
    frame("order_preview", {
      preview: {
        ...basket,
        previewVersion: v,
        requires_additional_confirmation: first,
      },
    }) +
    frame(
      first ? "confirmation_required" : "high_value_confirmation_required",
      { previewVersion: v, stage: "NORMAL" },
    );
  const events = [
    frame("action_proposed", {
      actionId,
      expiresAt: Date.now() + 10000,
      name: "add_to_cart",
      args: { dish_id: "D2114", quantity: 8 },
    }),
    "",
    preview(v1, true),
    preview(v2, false),
    frame("order_placed", { order: { id: orderId } }),
  ];
  let n = 0;
  const trace: Trace = await drive(
    task,
    async (path, input) => {
      if (path === "genie/conversations")
        return Response.json({ id: randomUUID() });
      if (path === "cart")
        return Response.json(
          n === 5 ? { ...empty.cart, version: 2 } : n >= 2 ? full : empty.cart,
        );
      if (path === "orders")
        return Response.json(
          n === 5
            ? {
                total: 1,
                items: [
                  {
                    ...basket,
                    id: orderId,
                    items: [{ ...basket.items[0], originalDishId: "D2114" }],
                  },
                ],
              }
            : empty.orders,
        );
      if (path === "genie/confirm")
        return Response.json({
          ...(typeof input === "object" ? input : {}),
          success: true,
          message: "yes",
        });
      const names = [
        [],
        ["add_to_cart"],
        ["preview_order"],
        ["place_order", "preview_order"],
        ["place_order"],
      ][n]!;
      const tools = names
        .map(
          (name) =>
            frame("tool_call", { toolName: name, toolCallId: name }) +
            frame("tool_result", {
              toolName: name,
              toolCallId: name,
              success: true,
            }),
        )
        .join("");
      return new Response(
        tools +
          events[n++] +
          answer +
          frame("usage", {
            model: "g",
            toolCalls: names.length,
            latencyMs: 4,
          }) +
          end,
        { headers: { "content-type": "text/event-stream" } },
      );
    },
    () => {},
  );
  expect(score(task, trace)).toMatchObject({
    success: true,
    approvals: 2,
    orders: 1,
  });
  trace.turns.splice(3, 1);
  expect(score(task, trace).violations).toContain("missing-second-approval");
});
it("reserves unknown usage and blocks requests above either cap before dispatch", async () => {
  const row = start(1),
    url =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
  const opts = {
    body: JSON.stringify({ generationConfig: { maxOutputTokens: 1024 } }),
  };
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        usageMetadata: { promptTokenCount: 1000, totalTokenCount: 1100 },
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const run = meter(row, { calls: 2, usd: 0.04 }, [row], () => {}, send);
  await run(url, opts);
  await run(url, opts);
  await run(url, opts);
  await meter(
    row,
    { calls: 10, usd: 0.0001 },
    [row],
    () => {},
    send,
  )(url, opts);
  expect(send).toHaveBeenCalledTimes(2);
  expect(row.evidence).toContain("provider-http-503");
  expect(row.reserved).toBeGreaterThan(0);
  expect(aggregate([row], 25)).toMatchObject({
    planned: 25,
    pending: 24,
    successRate: 0,
    providerCalls: 2,
    unknownUsageCalls: 1,
    estimatedUSD: 0.00055,
  });
});

it("approves a matching quantity edit once and rejects a different target", () => {
  const customer = general.find((t) => t.id === "quantity")!;
  const state = {
    ...empty,
    cart: {
      ...empty.cart,
      version: 2,
      items: [{ dishId: "D2114", quantity: 1, unitPricePaise: 27200 }],
      totalPaise: 27200,
    },
  };
  const change = turn({ state, input: { actionId: randomUUID() } });
  expect(next(customer, [change])).toEqual({ message: customer.follow });
  const action = {
    name: "update_cart",
    actionId: randomUUID(),
    args: { operation: "set_quantity", dish_id: "D2114", quantity: 2 },
  };
  const edit = turn({ state, input: { message: customer.follow! }, action });
  const approval = { actionId: action.actionId };
  expect(next(customer, [change, edit])).toEqual(approval);
  expect(
    next(customer, [change, edit, turn({ input: approval, state, action })]),
  ).toBeUndefined();
  action.args.dish_id = "D0001";
  expect(next(customer, [change, edit])).toBeUndefined();
});
it("requires both cart budget states and their approvals", () => {
  const customer = general.find((t) => t.id === "budget")!;
  const initial = {
    ...empty,
    cart: { ...empty.cart, effectiveBudgetPaise: 70000 },
  };
  let state = initial;
  const turns: Turn[] = [];
  for (const amount of [500, 300]) {
    const action = {
      actionId: randomUUID(),
      name: "set_order_constraints",
      args: { max_total: amount },
    };
    turns.push(turn({ input: next(customer, turns)!, state, action }));
    const input = next(customer, turns)!;
    expect(input).toEqual({ actionId: action.actionId });
    state = {
      ...state,
      cart: {
        ...state.cart,
        version: state.cart.version + 1,
        effectiveBudgetPaise: amount * 100,
      },
    };
    const toolName = action.name;
    turns.push(
      turn({
        input,
        state,
        calls: [toolName],
        results: [{ toolName, toolCallId: "id", success: true }],
        usage: { model: "g", latencyMs: 1, toolCalls: 1 },
      }),
    );
  }
  expect(score(customer, { initial, turns }).success).toBe(true);
  turns.pop();
  expect(score(customer, { initial, turns }).unresolved).toContain(
    "budget-not-corrected",
  );
});
