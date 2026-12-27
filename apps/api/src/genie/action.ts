import { preferencePatch, preferences } from "../preferences.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { cartOutput } from "../mcp/contracts.js";
import { constraintsSchema, tighten } from "../safety/limits.js";
import { orderSchema } from "./confirmation-controller.js";
import { byDish } from "./vocabulary.js";
import type { ToolCall } from "./tool-registry.js";
import type { ToolSpec } from "./tool-loop.js";

const repeatLines = z
  .array(
    z.strictObject({
      dish_id: z.string().regex(/^D\d{4}$/),
      quantity: z.number().int().min(1).max(20),
      historicalPaise: z.number().int().positive(),
    }),
  )
  .min(1)
  .max(8);
export type RepeatLines = z.infer<typeof repeatLines>;

const action = z.object({
  actionId: z.string().uuid(),
  expiresAt: z.number(),
  profileVersion: z.number().int(),
  version: z.number().int(),
  name: z.enum([
    "add_to_cart",
    "update_cart",
    "set_order_constraints",
    "cancel_order",
    "update_my_preferences",
    "reset_my_preferences",
  ]),
  args: z.record(z.unknown()),
  summary: z.string(),
  limits: constraintsSchema.optional(),
  repeat: repeatLines.optional(),
});

const cart = cartOutput.cart;
const menu = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    isOpen: z.literal(true),
  }),
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      pricePaise: z.number(),
      eligibility: z.literal("eligible"),
    }),
  ),
});
const money = (paise: number) => "₹" + paise / 100;

export class ActionError extends Error {}

export function cartReceipt(value: unknown) {
  const c = cart.parse(value);
  return [
    c.restaurant?.name,
    ...c.items.map(
      (i) => i.quantity + " × " + i.name + " · " + money(i.subtotalPaise),
    ),
    "Cart total " + money(c.totalPaise),
    "Budget " + money(c.effectiveBudgetPaise),
    ...Object.entries(c.constraints)
      .filter(([, v]) => v != null && String(v))
      .map(([k, v]) =>
        k === "maxBudgetPaise"
          ? "Cart limit " + money(Number(v))
          : k + " · " + String(v),
      ),
    ...c.eligibilityIssues,
  ]
    .filter(Boolean)
    .join("\n");
}

// Model proposals carry no authority. Only the immediately preceding persisted
// assistant event can be approved, after beginTurn has serialized this conversation.
export async function propose(
  call: ToolCall,
  name: string,
  args: Record<string, unknown>,
  profileVersion: number,
  limits: z.infer<typeof constraintsSchema> = {},
  repeat?: RepeatLines,
) {
  const base = {
    actionId: randomUUID(),
    expiresAt: Date.now() + 300_000,
    name,
    args,
    profileVersion,
    limits,
    repeat,
  };
  if(name==="update_my_preferences" || name==="reset_my_preferences"){
    const summary=name==="reset_my_preferences" ?
      "Reset saved spice, cuisines and dislikes only. Keep allergies, diet, city and budget." :
      "Save preferences\n"+Object.entries(preferencePatch.parse(args)).map(([key,value])=>
        (key==="allergens"?"Add allergies":key.replaceAll("_"," "))+" · "+
        (key==="budget"?"₹":"")+(Array.isArray(value)?value.join(", ")||"none":value??"none")).join("\n");
    return action.parse({...base,version:profileVersion,summary});
  }
  if (name === "cancel_order") {
    const order = orderSchema.parse(
      (await call("track_order", { order_id: args.order_id })).order,
    );
    if (
      order.id !== args.order_id ||
      !["PLACED", "ACCEPTED", "PREPARING"].includes(order.status)
    )
      throw new ActionError("Order changed or no longer cancellable.");
    return action.parse({
      ...base,
      args: { order_id: order.id },
      version: 0,
      summary:
        "Cancel order " +
        order.id +
        " · " +
        order.status +
        " · " +
        money(order.totalPaise),
    });
  }
  const c = cart.parse((await call("view_cart", {})).cart);
  const { max_total, ...filters } = limits;
  const budget = Math.min(
    c.effectiveBudgetPaise,
    (max_total ?? Infinity) * 100,
  );
  const op = name === "update_cart" ? args.operation : name;
  const old = c.items.find(
    (i) => i.dishId === (args.old_dish_id ?? args.dish_id),
  );
  let summary: string;
  if (op === "set_order_constraints") {
    const limits = constraintsSchema.parse(args);
    tighten({}, limits);
    if (!Object.keys(limits).length)
      throw new ActionError("No limits supplied.");
    summary = Object.entries(limits)
      .map(
        ([k, v]) =>
          k.replaceAll("_", " ") +
          " · " +
          (k === "max_total" ? "₹" : "") +
          String(v) +
          (k === "max_eta" ? " min" : ""),
      )
      .join("\n");
  } else if (op === "clear") {
    summary = "Clear all items and limits\n" + cartReceipt(c);
  } else if (op === "remove" || op === "set_quantity") {
    if (!old) throw new ActionError("Item is no longer in the cart.");
    if (
      op === "set_quantity" &&
      c.totalPaise -
        old.subtotalPaise +
        old.unitPricePaise * Number(args.quantity) >
        budget
    )
      throw new ActionError("Quantity or budget exceeded.");
    summary =
      (op === "remove"
        ? "Remove "
        : "Set quantity to " + String(args.quantity) + " × ") +
      old.name +
      " (" +
      old.dishId +
      ")";
  } else {
    const id = String(args.new_dish_id ?? args.dish_id);
    const branch = byDish.get(id)?.restaurant_id;
    if (
      !branch ||
      (c.restaurant && c.restaurant.id !== branch) ||
      (op === "swap" && (!old || c.items.some((i) => i.dishId === id)))
    )
      throw new ActionError("Check the dish and current restaurant.");
    const checked = menu.safeParse(
      await call("get_menu", {
        restaurant_id: branch,
        limit: 100,
        ...filters,
        ...(max_total != null && { max_price: max_total }),
      }),
    );
    if (!checked.success)
      throw new ActionError(
        "The restaurant is closed or its eligible menu is unavailable.",
      );
    const m = checked.data;
    if (repeat) {
      if (
        name !== "add_to_cart" ||
        repeat[0]?.dish_id !== id ||
        repeat[0].quantity !== args.quantity ||
        new Set(repeat.map((i) => i.dish_id)).size !== repeat.length ||
        m.restaurant.id !== branch
      )
        throw new ActionError("Invalid meal selection.");
      let total = c.totalPaise;
      const details = repeat.map((line, index) => {
        const current = m.items.find((d) => d.id === line.dish_id);
        if (!current)
          throw new ActionError(
            line.dish_id +
              " is unavailable under current restrictions. No substitution made.",
          );
        const already =
          c.items.find((i) => i.dishId === line.dish_id)?.quantity ?? 0;
        if (already + line.quantity > 20)
          throw new ActionError("Quantity exceeded.");
        total += current.pricePaise * line.quantity;
        return (
          (index ? "Next approval: " : "Approve now: ") +
          line.quantity +
          " × " +
          current.name +
          " (" +
          current.id +
          ") · " +
          money(current.pricePaise) +
          " each" +
          (line.historicalPaise !== current.pricePaise
            ? " (previously " + money(line.historicalPaise) + ")"
            : "")
        );
      });
      if (total > budget)
        throw new ActionError(
          "The selected meal exceeds the remaining budget.",
        );
      summary = [
        m.restaurant.name,
        ...details,
        "Cart after all approvals · " + money(total),
      ].join("\n");
      return action.parse({ ...base, version: c.version, summary });
    }
    const dish = m.items.find((d) => d.id === id);
    if (!dish || m.restaurant.id !== branch)
      throw new ActionError("Dish unavailable under current limits.");
    const qty = Number(args.quantity ?? old?.quantity);
    const added = qty + (op === "swap" ? 0 : (old?.quantity ?? 0));
    const total =
      c.totalPaise +
      qty * dish.pricePaise -
      (op === "swap" ? (old?.subtotalPaise ?? 0) : 0);
    if (added > 20 || total > budget)
      throw new ActionError("Quantity or budget exceeded.");
    summary =
      (op === "swap"
        ? "Replace " + old?.name + " (" + old?.dishId + ") with "
        : "Add ") +
      qty +
      " × " +
      dish.name +
      " (" +
      id +
      ") · " +
      m.restaurant.name +
      " · " +
      money(dish.pricePaise) +
      " each\nCart total " +
      money(total);
  }
  return action.parse({ ...base, version: c.version, summary });
}

export async function approveChange(
  call: ToolCall,
  specs: ToolSpec[],
  previous: { role: string; structuredEvents: unknown } | undefined,
  id: string,
  profileVersion: number,
  next?: (change: z.infer<typeof action>) => void,
) {
  const events = z
    .array(z.object({ event: z.string(), data: z.unknown() }))
    .safeParse(previous?.structuredEvents);
  const proposal = action.safeParse(
    events.success
      ? events.data.find((e) => e.event === "action_proposed")?.data
      : null,
  );
  if (
    previous?.role !== "ASSISTANT" ||
    !proposal.success ||
    proposal.data.actionId !== id ||
    proposal.data.profileVersion !== profileVersion ||
    proposal.data.expiresAt <= Date.now()
  )
    throw new ActionError("Change expired or superseded.");
  const p = proposal.data;
  const args = z
    .record(z.unknown())
    .parse(specs.find((t) => t.name === p.name)?.inputSchema.parse(p.args));
  const fresh = await propose(
    call,
    p.name,
    args,
    profileVersion,
    p.limits,
    p.repeat,
  );
  if (
    fresh.version !== p.version ||
    fresh.summary !== p.summary ||
    p.expiresAt <= Date.now()
  )
    throw new ActionError("The cart or order changed. Review it again.");
  if(p.name==="update_my_preferences" || p.name==="reset_my_preferences"){
    const result=await call(p.name,{...args,expected_version:profileVersion,...(p.name==="reset_my_preferences" && {confirmed:true})});
    const saved=preferences.parse(result.preferences);
    const review=await call("view_cart",{}).catch(()=>null);
    const current=cart.safeParse(review?.cart);
    return "Preferences saved · "+saved.city+" · "+saved.diet+" · ₹"+saved.budget+
      (saved.allergens.length?"\nAllergies · "+saved.allergens.join(", "):"")+
      (!current.success?"\nRefresh the cart to review eligibility.":current.data.eligibilityIssues.length?"\nReview cart · "+current.data.eligibilityIssues.join(" · "):"");
  }
  if (p.name === "cancel_order") {
    const order = orderSchema.parse((await call(p.name, args)).order);
    return (
      "Order " +
      order.id +
      " · " +
      order.status +
      " · " +
      money(order.totalPaise)
    );
  }
  const updated = (await call(p.name, { ...args, expected_version: p.version }))
    .cart;
  const receipt = cartReceipt(updated);
  const rest = p.repeat?.slice(1);
  if (next && rest?.[0]) {
    const { dish_id, quantity } = rest[0];
    // Never replay a successful add if the next line cannot be proposed.
    try {
      const change = await propose(
        async (name, input) =>
          name === "view_cart" ? { cart: updated } : call(name, input),
        "add_to_cart",
        { dish_id, quantity },
        profileVersion,
        p.limits,
        rest,
      );
      next(change);
      return receipt + "\n" + change.summary;
    } catch {
      return receipt + "\nRemaining items need a fresh review.";
    }
  }
  return receipt;
}
