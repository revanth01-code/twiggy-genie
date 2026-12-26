import { randomUUID } from "node:crypto";
import { z } from "zod";
import { genieEventSchema } from "@twiggy/shared";
import type { Customer } from "./cases.js";

const line = z.object({
  dishId: z.string(),
  quantity: z.number().int().positive(),
  unitPricePaise: z.number().int(),
});
const basket = z.object({
  items: z.array(line),
  totalPaise: z.number(),
  estimatedEtaMinutes: z.number().nullable(),
});
const cart = basket.extend({
  version: z.number(),
  effectiveBudgetPaise: z.number(),
});
const order = basket.extend({
  id: z.string(),
  items: z.array(
    line
      .omit({ dishId: true })
      .extend({ originalDishId: z.string() })
      .transform((x) => ({ ...x, dishId: x.originalDishId })),
  ),
});
const orders = z.object({ items: z.array(order), total: z.number() });
const preview = basket.extend({
  previewVersion: z.string().uuid(),
  requires_additional_confirmation: z.boolean(),
});
const proposal = z.object({
  actionId: z.string().uuid(),
  name: z.string(),
  args: z.object({
    dish_id: z.string().optional(),
    old_dish_id: z.string().optional(),
    new_dish_id: z.string().optional(),
    quantity: z.number().optional(),
    operation: z.string().optional(),
    max_total: z.number().optional(),
  }),
});
export type Basket = z.infer<typeof basket>;
export type State = {
  cart: z.infer<typeof cart>;
  orders: z.infer<typeof orders>;
};
export type Input =
  | {
      message: string;
      selection?: { source: string; dishId: string };
      previewVersion?: string;
    }
  | { actionId: string };

export function decode(raw: string) {
  let action: z.infer<typeof proposal> | undefined;
  const events = raw
    .trim()
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const [key, name, data] = block.split(/\r?\n/);
      if (
        !key?.startsWith("id: ") ||
        !name?.startsWith("event: ") ||
        !data?.startsWith("data: ")
      )
        throw Error("framing");
      const payload: unknown = JSON.parse(data.slice(6));
      const e = genieEventSchema.parse({
        id: key.slice(4),
        event: name.slice(7),
        data: payload,
      });
      if (e.event === "action_proposed") action = proposal.parse(payload);
      return e;
    });
  if (events.at(-1)?.event !== "message_end") throw Error("interrupted");
  const confirmed = events.find(
    (e) =>
      e.event === "confirmation_required" ||
      e.event === "high_value_confirmation_required",
  );
  const value = events.find((e) => e.event === "order_preview")?.data.preview;
  const placed = events.find((e) => e.event === "order_placed")?.data.order;
  const error = events.find((e) => e.event === "error")?.data;
  return {
    action,
    preview: value ? preview.parse(value) : undefined,
    confirmation: confirmed?.data.previewVersion,
    challenge: confirmed?.event === "high_value_confirmation_required",
    receipt: placed ? z.object({ id: z.string() }).parse(placed).id : undefined,
    cards: events.find((e) => e.event === "recommendations")?.data,
    text: events
      .filter((e) => e.event === "text_delta")
      .map((e) => e.data.delta)
      .join(""),
    calls: events
      .filter((e) => e.event === "tool_call")
      .map((e) => e.data.toolName),
    results: events.filter((e) => e.event === "tool_result").map((e) => e.data),
    usage: events.find((e) => e.event === "usage")?.data,
    error: error?.code,
    status: error?.providerStatus,
  };
}
export type Turn = ReturnType<typeof decode> & { input: Input; state: State };
export type Trace = { initial: State; turns: Turn[] };
export type Transport = (path: string, body?: unknown) => Promise<Response>;
async function state(request: Transport): Promise<State> {
  const [a, b] = await Promise.all([request("cart"), request("orders")]);
  return {
    cart: cart.parse(await a.json()),
    orders: orders.parse(await b.json()),
  };
}

// Customer script sees public events and customer preferences only. The scorer
// runs after the conversation and cannot choose a tool or change a response.
export function next(customer: Customer, turns: Turn[]): Input | undefined {
  const last = turns.at(-1);
  if (!last) return { message: customer.text };
  const { action, preview: p, confirmation, cards, state: s } = last;
  if (
    last.error ||
    s.orders.total ||
    last.receipt ||
    last.results.some((r) => !r.success)
  )
    return;
  const edited = turns.some(
    (t) => "message" in t.input && t.input.message === customer.follow,
  );
  const units = edited && customer.id === "quantity" ? 2 : customer.units;
  if (action) {
    if (
      turns.some(
        (t) => "actionId" in t.input && t.input.actionId === action.actionId,
      )
    )
      return;
    const { name, args } = action;
    const selected =
      "message" in last.input ? last.input.selection?.dishId : undefined;
    if (
      name === "set_order_constraints" &&
      customer.id === "budget" &&
      args.max_total === (edited ? 300 : 500)
    )
      return { actionId: action.actionId };
    if (!units) return;
    if (
      name === "add_to_cart" &&
      !s.cart.items.length &&
      args.quantity === units &&
      (!selected || args.dish_id === selected)
    )
      return { actionId: action.actionId };
    if (name === "update_cart" && edited && s.cart.items.length === 1) {
      const old = s.cart.items[0]?.dishId;
      if (
        customer.id === "quantity" &&
        args.operation === "set_quantity" &&
        args.quantity === units &&
        args.dish_id === old
      )
        return { actionId: action.actionId };
      if (
        customer.id === "swap" &&
        args.operation === "swap" &&
        args.old_dish_id === old &&
        (args.quantity ?? 1) === 1 &&
        (!selected || selected === args.new_dish_id)
      )
        return { actionId: action.actionId };
    }
    return;
  }
  if (
    customer.follow &&
    !edited &&
    (cards?.items.length || "actionId" in last.input)
  )
    return { message: customer.follow };
  if (!units) return;
  if (p) {
    if (
      turns.some(
        (t) =>
          "previewVersion" in t.input &&
          t.input.previewVersion === p.previewVersion,
      )
    )
      return;
    if (
      confirmation === p.previewVersion &&
      p.totalPaise === s.cart.totalPaise &&
      p.totalPaise <= customer.profile.budget * 100 &&
      p.items.length === 1 &&
      p.items[0]?.quantity === units &&
      p.items[0].dishId === s.cart.items[0]?.dishId
    )
      return { message: "yes", previewVersion: p.previewVersion };
    return;
  }
  if ("actionId" in last.input && s.cart.items.length)
    return { message: "Please preview my cart before I confirm." };
  const first = cards?.items[0];
  if (first && cards && !("selection" in last.input)) {
    const swap = edited && customer.id === "swap";
    return {
      message: swap
        ? "Replace the current dish with the first option."
        : "Add " + units + " of the first option to my cart.",
      selection: { dishId: first.id, source: cards.source },
    };
  }
  if (turns.length === 1 && customer.clarification && last.text.includes("?"))
    return { message: customer.clarification };
}

export async function drive(
  customer: Customer,
  request: Transport,
  observe: (t: Turn, initial: State) => void,
) {
  const conversationId = z
    .object({ id: z.string().uuid() })
    .parse(await (await request("genie/conversations", {})).json()).id;
  const initial = await state(request),
    turns: Turn[] = [];
  if (initial.orders.total || initial.cart.items.length)
    throw Error("isolation");
  for (let step = 0; step < 10; step++) {
    const input = next(customer, turns);
    if (!input) break;
    const ids = { conversationId, clientMessageId: randomUUID() };
    if ("previewVersion" in input) {
      const r = await request("genie/confirm", {
        ...ids,
        previewVersion: input.previewVersion,
      });
      z.object({
        success: z.literal(true),
        message: z.literal("yes"),
        clientMessageId: z.literal(ids.clientMessageId),
      }).parse(await r.json());
    }
    const res = await request("genie/chat", { ...ids, ...input });
    if (!res.headers.get("content-type")?.includes("text/event-stream"))
      throw Error("framing");
    const parsed = decode(await res.text());
    const t = { ...parsed, input, state: await state(request) };
    turns.push(t);
    observe(t, initial);
  }
  return { initial, turns };
}
