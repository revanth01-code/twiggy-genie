import { exclusions } from "./query.js";
import type { ToolSet } from "ai";

export function turnIntent(message: string) {
  const text = message.trim().replace(/^(?:yes,?\s+(?:but\s+)?|please\s+)/i, "");
  if (
    /^(?:show|recommend|find|suggest|what|which|can|could|would|don't|do not)\b/i.test(text) ||
    /\b(?:don't|do not|without ordering|recommend|suggest)\b/i.test(text)
  )
    return "read";
  if (/^(?:order something|order)[.?!]*$/i.test(text)) return "clarify";
  if (/^(?:order|add|buy)\b/i.test(text)) return "add";
  if (/^(?:make it|set quantity|change quantity)\b/i.test(text)) return "set_quantity";
  if (/^(swap|replace)\b/i.test(text)) return "swap";
  if (/^remove\b/i.test(text)) return "remove";
  if (/^clear (?:my |the )?cart[.!]?$/i.test(text)) return "clear";
  if (/^cancel (?:my |the )?order\b/i.test(text)) return "cancel";
  if (/^(?:preview|checkout|check out)\b/i.test(text)) return "preview";
  if (/^(?:it|that|do it|order something|maybe|change it|something|order)[.?!]*$/i.test(text))
    return "clarify";
  return "read";
}

export type Intent = ReturnType<typeof turnIntent>;

export function selectTools(registry: ToolSet, intent: Intent, hasMenu: boolean) {
  const names = new Set<string>();
  if (intent === "read" || intent === "swap" || (intent === "add" && !hasMenu)) {
    names.add("get_menu");
    names.add("search_restaurants");
  }
  if (intent === "read") {
    names.add("view_cart");
    names.add("track_order");
  }
  if (intent === "add") names.add("add_to_cart");
  if (["set_quantity", "remove", "swap", "clear"].includes(intent)) names.add("update_cart");
  if (intent === "cancel") names.add("cancel_order");
  return Object.fromEntries(Object.entries(registry).filter(([name]) => names.has(name)));
}

export function restrictions(message: string) {
  const max = message.match(/(?:under|budget(?: of)?|up to)\s*(?:rs\.?|₹|inr)?\s*(\d+)/i)?.[1];
  const eta = message.match(/within\s+(\d+)\s*min/i)?.[1];
  return {
    ...(/\bjain\b/i.test(message)
      ? { diet: "jain" }
      : /\bveg(?:etarian)?\b/i.test(message) && !/non[- ]?veg/i.test(message)
        ? { diet: "veg" }
        : /\beggetarian\b/i.test(message)
          ? { diet: "eggetarian" }
          : {}),
    ...(exclusions(message).length ? { excluded_allergens: exclusions(message) } : {}),
    ...(/less spicy/i.test(message) ? { max_spice_level: 2 } : {}),
    ...(max ? { max_total: Number(max) } : {}),
    ...(eta ? { max_eta: Number(eta) } : {}),
    ...(/\bspicy\b/i.test(message) && !/\b(?:not|less) spicy\b/i.test(message) ? { min_spice_level: 3 } : {})
  };
}
