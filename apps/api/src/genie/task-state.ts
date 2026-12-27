import {
  publicActionSchema,
  recommendationsSchema,
  selectionSchema,
} from "@twiggy/shared";
import { z } from "zod";
import { lastSearchLimits } from "./discovery.js";
import { constraintsSchema } from "../safety/limits.js";

const stored = z.array(
  z.object({ event: z.string(), data: z.record(z.unknown()) }),
);
const line = z.object({
  dishId: selectionSchema.shape.dishId,
  quantity: z.number().int().min(1).max(20),
});

// Project only reference data from the last four exchanges. A saved proposal
// is never an authorization and a previous cart is never a live price quote.
export function taskState(
  messages: readonly { role: string; structuredEvents: unknown }[],
) {
  let limits: z.infer<typeof constraintsSchema> = {};
  let cards: z.infer<typeof recommendationsSchema> | undefined;
  let selected: z.infer<typeof line>[] | undefined;
  let pending: unknown;
  let proposalLimits: typeof limits | undefined;
  let recentOrders: string[] | undefined;
  let afterReceipt = false;
  let found = false;
  for (const [index, m] of messages.slice(1, 9).entries()) {
    if (m.role !== "ASSISTANT") continue;
    const parsed = stored.safeParse(m.structuredEvents);
    if (!parsed.success) break;
    const events = parsed.data;
    if (events.some((e) => ["error", "order_placed"].includes(e.event))) break;
    const get = (key: string) => events.find((e) => e.event === key)?.data;
    const lookup = [...events]
      .reverse()
      .find(
        (e) => e.event === "tool_result" && e.data.toolName === "order_history",
      );
    if (lookup && !recentOrders && !found) {
      const ids = z
        .array(z.string().uuid())
        .max(5)
        .safeParse(lookup.data.resultIds);
      if (ids.success) recentOrders = ids.data;
    }
    const preview = get("order_preview")?.preview;
    const cart = get("cart_updated")?.cart;
    if (index === 0) {
      afterReceipt = Boolean(cart || preview);
      const change = publicActionSchema.safeParse(get("action_proposed"));
      if (
        change.success &&
        change.data.name &&
        change.data.expiresAt > Date.now()
      ) {
        pending = { change: change.data.name, ...change.data.args };
        const saved = constraintsSchema.safeParse(
          get("action_proposed")?.limits,
        );
        if (saved.success) proposalLimits = saved.data;
      } else if (preview)
        pending = get("high_value_confirmation_required")
          ? "additional approval"
          : "checkout";
    }
    if (preview || cart) {
      const snapshot = z
        .object({ items: z.array(line) })
        .safeParse(preview ?? cart);
      if (snapshot.success) selected = snapshot.data.items.slice(0, 6);
      // An approved change immediately follows its stored proposal.
      if (cart && !found && selected?.length) {
        const prior = stored.safeParse(messages[index + 2]?.structuredEvents);
        const saved = prior.success
          ? prior.data.find((e) => e.event === "action_proposed")?.data.limits
          : undefined;
        const checked = constraintsSchema.safeParse(saved);
        if (checked.success) limits = checked.data;
      }
      break;
    }
    if (found) continue;
    const rec = recommendationsSchema.safeParse(get("recommendations"));
    if (rec.success) {
      const checked = constraintsSchema.safeParse(rec.data.constraints);
      if (!checked.success) break;
      limits = checked.data;
      cards = rec.data;
      pending ??= "selection";
      found = true;
    } else if (
      events.some(
        (e) =>
          e.event === "tool_call" &&
          ["search_restaurants", "get_menu"].includes(String(e.data.toolName)),
      ) &&
      !get("action_proposed")
    ) {
      limits = lastSearchLimits(events);
      pending ??= "refinement";
      found = true;
    }
  }
  return {
    recentOrders,
    afterReceipt,
    cards,
    limits: proposalLimits ?? limits,
    selected,
    pending,
  };
}
