import type { ToolSet } from "ai";
export const selectionVerb = /^(?:let'?s go with|go with|i(?:'ll| will) (?:take|have)|pick|select|choose)\b/i;
export function turnIntent(message: string) {
  const text = message.trim().replace(/^(?:yes,?\s+(?:but\s+)?|please\s+)/i, "");
  if (
    /^(?:show|recommend|find|suggest|what|which|can|could|would|don't|do not)\b/i.test(text) ||
    /\b(?:don't|do not|without ordering|recommend|suggest)\b/i.test(text)
  )
    return "read";
  if (/^(?:order something|order)[.?!]*$/i.test(text)) return "clarify";
  if (selectionVerb.test(text) || /^(?:give me|get me|i want to order|order|add|buy)\b/i.test(text))
    return "add";
  if (/^(?:make it|set quantity|change quantity)\b/i.test(text)) return "set_quantity";
  if (/^(swap|replace)\b/i.test(text)) return "swap";
  if (/^remove\b/i.test(text)) return "remove";
  if (/^clear (?:my |the )?cart[.!]?$/i.test(text)) return "clear";
  if (/^(?:track|where is) (?:my |the )?order\b/i.test(text)) return "track";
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
  return Object.fromEntries(Object.entries(registry).filter(([name]) => names.has(name)));
}
