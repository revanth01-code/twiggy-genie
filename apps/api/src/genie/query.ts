import { z } from "zod";
import {
  pendingSlotSchema,
  recommendationsSchema,
  selectionSchema,
  type Recommendations
} from "@twiggy/shared";
import { constraintsSchema, intersect } from "../safety/limits.js";
import { selectionVerb, turnIntent } from "./intent.js";
import {
  extractMultilingualQuantityEdit,
  hasModifiedApprovalCue,
  isCartViewRequest,
  normalizeMultilingualText,
} from "./multilingual.js";

import { cuisines, terms, branches, byDish, byRestaurant, restaurants } from "./vocabulary.js";
import { allergenAliases } from "@twiggy/shared";

const aliases = new Map(
  Object.entries({
    sweet: "Desserts",
    sweets: "Desserts",
    dessert: "Desserts",
    mithai: "Desserts",
    meetha: "Desserts",
    mitha: "Desserts",
    मीठा: "Desserts",
    मिठाई: "Desserts",
    "n indian": "North Indian",
    "s indian": "South Indian",
    "n indian food": "North Indian",
    "north indian food": "North Indian",
    "south indian food": "South Indian",
    noodles: "Noodles",
    biryani: "Biryani",
    biriyani: "Biryani",
    chiness: "Chinese",
    dosa: "Dosa",
    dosai: "Dosa",
    idli: "Idli",
    idly: "Idli",
    paneer: "Paneer",
    "paneer tikka": "Paneer Tikka",
    golgappa: "Pani Puri",
    "pani puri": "Pani Puri",
    डोसा: "Dosa",
    "मसाला डोसा": "Masala Dosa",
    बिरयानी: "Biryani",
    चाइनीज़: "Chinese",
    "चीनी खाना": "Chinese",
    "उत्तर भारतीय": "North Indian",
    "दक्षिण भारतीय": "South Indian"
  })
);
const protectedWords = [
  "vegetarian",
  "nonveg",
  "vegan",
  "jain",
  "eggetarian",
  "peanut",
  "peanuts",
  "dairy",
  "gluten",
  "shellfish",
  "allergy",
  "without",
  "under",
  "within",
  "budget",
  "confirm",
  "quantity",
  "nahi",
  "halal",
  "kosher",
  "minutes"
];
// Adjacent transpositions count as one edit. Only used for short catalogue phrases.
function distance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => i + j)
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      rows[i]![j] = Math.min(
        rows[i - 1]![j]! + 1,
        rows[i]![j - 1]! + 1,
        rows[i - 1]![j - 1]! + Number(a[i - 1] !== b[j - 1]),
        i > 1 && j > 1 && a[i - 2] === b[j - 1] && a[i - 1] === b[j - 2] ? rows[i - 2]![j - 2]! + 1 : Infinity
      );
    }
  return rows[a.length]![b.length]!;
}

export function translate(raw: string) {
  return raw
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .trim()
    .toLowerCase()
    .replace(/\bi'm\b/g, "i am")
    .replace(/\b(?:i|we)'d like\b/g, "want")
    .replace(/\s+/g, " ")
    .replace(/[.!।]+$/, "")
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/\b(?:andar|ander)\b/g, "andar")
    .replace(/\b(?:dikaho|dikhaao|dikha do|dikhao)\b/g, "show")
    .replace(/\b(?:fod|fo+od|food+)\b/g, "food")
    .replace(/\b(?:eggetarian|egg[ -]?vegetarian|ovo[ -]?vegetarian)\b/g, "eggetarian")
    .replace(/^(?:bhai|भाई)[, ]+/, "")
    .replace(/(?:₹|rs\.? |inr )(\d+) (ke andar|के अंदर)/g, "$1 $2")
    .replace(/\b(?:pure veg|shakahari|shaakahari)\b/g, "veg")
    .replace(/शाकाहारी|वेज/g, "veg")
    .replace(/जैन/g, "jain")
    .replace(/मूंगफली|moongfali/g, "peanut")
    .replace(
      /(?:peanuts?|dairy|gluten|soy|eggs?|shellfish) (?:nahi chahiye|नहीं चाहिए)/g,
      (s) => "no " + s.split(" ")[0]
    )
    .replace(/(?:thoda |थोड़ा )?(?:kam teekha|कम तीखा)(?: chahiye| चाहिए)?/g, "less spicy")
    .replace(/तीखा|teekha/g, "spicy")
    .replace(/(\d+) *(?:rupaye |rupees |रुपये )?(?:ke andar|के अंदर)/g, "under $1")
    .replace(/(\d+) *(?:minute|मिनट) (?:mein|में)/g, "within $1 minutes")
    .replace(/^(.*) (?:mangwa do|मंगवा दो)$/, "order $1")
    .replace(/kuch|कुछ/g, "something")
    .replace(
      /(?:isko|इसे|इसको) (ek|do|teen|एक|दो|तीन|\d+) (?:kar do|कर दो)/g,
      (_, n: string) => "make it " + ({ ek: 1, do: 2, teen: 3, एक: 1, दो: 2, तीन: 3 }[n] ?? n)
    )
    .replace(/(?:mera|मेरा) usual(?: (?:order|ऑर्डर))?(?: (?:batao|बताओ))?/g, "my usual")
    .replace(/\b(?:naashta|nashta|nasta)\b|नाश्ता/g, "breakfast")
    .replace(
      /\b(?:in|within|under|inside|in less than|arrives? in|delivered in) (\d+) (?:mins?|minutes?)\b/g,
      "within $1 minutes"
    )
    .replace(
      /\b(?:below|less than|at most|up to|budget(?: of)?|upto|max)\s+(?=(?:rs\.? ?|₹|inr )?\d)/g,
      "under "
    )
    .replace(/\b(?:allergic to|exclude|excluding|without|avoid|skip)\b/g, "no")
    .replace(/\b(peanuts?|dairy|gluten|soy|eggs?|shellfish)[ -]free\b/g, "no $1")
    .replace(/\b(?:within|in) (\d+)m\b/g, "within $1 minutes")
    .replace(/ (?:chahiye|dikhao|batao)$/, "")
    .replace(/,? (?:food )?(?:suggest karo|सुझाओ)$/, "")
    .trim();
}

const frame = z.object({
  normalized: z.string(),
  intent: z.enum([
    "read",
    "add",
    "set_quantity",
    "swap",
    "remove",
    "clear",
    "preview",
    "cancel",
    "track",
    "clarify"
  ]),
  route: z.enum(["search", "select", "memory", "order", "model", "clarify", "edit", "preview", "view_cart"]),
  constraints: constraintsSchema,
  search: recommendationsSchema.shape.filters.optional(),
  dishId: selectionSchema.shape.dishId.optional(),
  quantity: z.number().int().min(1).max(20).optional(),
  orderId: z.string().uuid().optional(),
  reference: z.string().optional(),
  memory: z.enum(["usual", "last", "previous", "reorder"]).optional(),
  assumption: z.string().optional(),
  question: z.string().optional(),
  pending: pendingSlotSchema.optional(),
  evidence: z.string(),
  explicitAction: z.boolean(),
  chooseOne: z.boolean().default(false)
});
export type Frame = z.infer<typeof frame>;
export type Limits = z.infer<typeof constraintsSchema>;
const quantityWords = new Map(
  ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].map((v, i) => [
    v,
    i
  ])
);
const numberOf = (s: string) => quantityWords.get(s) ?? Number(s);
const allergens = /\bno (peanuts?|tree nuts|tree_nut|dairy|milk|soy|gluten|eggs?|shellfish)\b/g;
const budget = /\bunder\s*(?:rs\.?|₹|inr)?\s*(\d+)\b(?![.,]\d)(?:\s+rupees?\b)?/g;
const duration = /\bwithin (\d+) minutes\b/g;
const dietary = /\b(?:veg(?:etarian)?|eggetarian|jain|less spicy|mild|spicy)\b/g;
export function restrictions(input: string): Limits {
  const text = input.toLowerCase();
  const exclusions = [...text.matchAll(allergens)].map((m) => allergenAliases[m[1]!]!);
  const prices = [...text.matchAll(budget)].map((m) => Number(m[1]));
  const times = [...text.matchAll(duration)].map((m) => Number(m[1]));
  const diet = /\bjain\b/.test(text)
    ? "jain"
    : /\bveg(?:etarian)?\b/.test(text)
      ? "veg"
      : /\beggetarian\b/.test(text)
        ? "eggetarian"
        : undefined;
  return {
    ...(diet ? { diet } : {}),
    ...(exclusions.length ? { excluded_allergens: [...new Set(exclusions)] } : {}),
    ...(prices.length ? { max_total: Math.min(...prices) } : {}),
    ...(times.length ? { max_eta: Math.min(...times) } : {}),
    ...(/\b(?:less spicy|mild)\b/.test(text)
      ? { max_spice_level: 2 }
      : /\bspicy\b/.test(text)
        ? { min_spice_level: 3 }
        : {})
  };
}
function link(phrase: string) {
  const singular = phrase
    .split(" ")
    .map((w) => (terms.has(w) ? w : w.endsWith("s") && terms.has(w.slice(0, -1)) ? w.slice(0, -1) : w))
    .join(" ");
  const exact = aliases.get(singular) ?? terms.get(singular) ?? terms.get(singular + "s");
  if (exact)
    return {
      name: exact,
      correction: phrase !== exact.toLowerCase() ? exact : undefined
    };
  if (phrase.length < 5 || phrase.length > 40) return;
  const max = phrase.length >= 14 ? 2 : 1;
  const candidates = [...terms]
    .filter(([key]) => Math.abs(key.length - phrase.length) <= max)
    .map(([key, name]) => ({ name, cost: distance(key, phrase) }))
    .filter((x) => x.cost <= max)
    .sort((a, b) => a.cost - b.cost);
  const best = candidates[0];
  if (best && best.cost !== candidates[1]?.cost) return { name: best.name, correction: best.name };
}
const ordinal = ["first", "second", "third", "fourth", "fifth", "sixth"];
const display = /^(.+?)\s*[·•]\s*(?:rs\.?|₹|inr)\s*\d+(?:\.\d+)?\s+at\s+(.+?)\s*\((d\d{4})\)$/;
const fillers =
  /\b(?:actually|instead|need|craving|please|i|am|me|can|you|some|a|an|the|want|would|like|have|looking|for|find|show|suggest|recommend|nearby|near|around|restaurants?|places?|centres?|centers?|food|options?|dish(?:es)?|cuisine|something|anything|and|with|that|lunch|dinner|rupees|in|to|my|is|any|only|at|from|of|today|now|deliver|delivery|served|arrives?|serve)\b/g;
const clean = (s: string) =>
  s
    .replace(/[^\p{L}\p{M}\d_]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
function extractModifiers(normalized: string) {
  const parsed = constraintsSchema.safeParse(restrictions(normalized));
  const stripped = normalized
    .replace(budget, " ")
    .replace(duration, " ")
    .replace(allergens, " ")
    .replace(/\b(?:keep\s+(?:the\s+)?)?(?:same|wahi|adhe)\s+budget\b/g, " ");
  if (
    !parsed.success ||
    /\b(?:under|within|budget|minutes?|mins?|inr|rs|rupees|hours?)\b|₹|\d[,.]\d/.test(stripped)
  )
    return "What budget in rupees or delivery time in minutes should I use?";
  const limits = parsed.data;
  if (
    /\b(?:no|without|not|never|don't|dont|nahi|mat|except|free|vegan|halal|kosher|non[- ]?veg|allerg\w*|n0|nott|vegg|nhi|minus|confirm|approve)\b|नहीं|कन्फर्म/.test(
      stripped
    ) ||
    stripped
      .split(/\W+/)
      .some(
        (w) =>
          w.length >= 3 && !protectedWords.includes(w) && protectedWords.some((t) => distance(w, t) === 1)
      ) ||
    /\b(?:and|or|,)\s*(?:peanuts?|tree nuts|dairy|milk|soy|gluten|eggs?|shellfish)\b/.test(stripped)
  )
    return "Which exact restriction or change should I apply?";
  return { limits, stripped };
}

function resolveReference(
  normalized: string,
  intent: Frame["intent"],
  main: string,
  previous: Recommendations | undefined,
  restaurant: string | undefined,
  count: boolean
) {
  const ordinalIndex = ordinal.findIndex((w) => clean(normalized).split(" ").includes(w));
  const cheapest = /\bcheapest\b/.test(normalized);
  const pointer = /\b(?:that|it|this|those|same|one|these|them)\b/.test(normalized);
  const selecting = selectionVerb.test(normalized);
  const isReference =
    !restaurant &&
    (selecting ||
      ordinalIndex >= 0 ||
      (cheapest && pointer) ||
      /^(?:the |that |this )/.test(normalized) ||
      (intent === "add" && previous && /\b(?:the|that|this|one|it)\b/.test(normalized) && !count));
  if (isReference) {
    const words = clean(
      main.replace(
        /\b(?:let|lets|s|go|i|ll|will|take|choose|add|order|pick|select|first|second|third|fourth|fifth|sixth|cheapest|one|it|this|those|cart|give|get)\b/g,
        " "
      )
    );
    const matches =
      previous?.items.filter((i) => !words || clean(i.name.toLowerCase()).includes(words)) ?? [];
    const options =
      ordinalIndex >= 0
        ? [matches[ordinalIndex]].filter((i) => i !== undefined)
        : cheapest
          ? matches.filter((i) => i.pricePaise === Math.min(...matches.map((m) => m.pricePaise)))
          : matches;
    if (options.length === 1) return options[0];
    if (matches.length || selecting || pointer || ordinalIndex >= 0) return "ambiguous";
  }
}

type DiscoverySlot = {
  text: string;
  pending?: z.infer<typeof pendingSlotSchema>;
  assumption?: string;
  ambiguous?: boolean;
};

function discoverySlot(text: string, prior?: Recommendations): DiscoverySlot | undefined {
  const phrase = text.replace(/\?$/, "").trim();
  const number = phrase.match(
    /^(?:(?:what|how) about |(?:try |for |actually |instead ))?(₹|rs\.? ?|inr )?(\d+)(?: (rupees?|minutes?|mins?|servings?))?(?: instead)?$/
  );
  if (number) {
    const n = Number(number[2]);
    const unit = number[3];
    const explicit =
      number[1] || unit?.startsWith("rupee")
        ? "budget"
        : unit?.startsWith("min")
          ? "eta"
          : unit
            ? "servings"
            : undefined;
    if (number[1] && unit && !unit.startsWith("rupee")) return { text, ambiguous: true };
    const pending = prior?.pending;
    const amount = prior?.constraints.max_total != null && n > 20 && !/^\d+$/.test(phrase);
    const kind = explicit ?? pending ?? (amount ? "budget" : undefined);
    if (kind === "budget" && n > 0 && n <= 10000000)
      return {
        text: "under " + n,
        assumption: !explicit ? "a budget of ₹" + n : undefined
      };
    if (kind === "eta" && n > 0 && n <= 1440) return { text: "within " + n + " minutes" };
    if (kind === "servings" && n >= 1 && n <= 20 && prior) return { text: "for " + n };
    if (!kind && /^for /.test(phrase) && n >= 1 && n <= 20 && prior) return { text: "for " + n };
    return { text, ambiguous: true };
  }
  if (/\b(?:same|wahi|adhe)\s+budget\b/.test(phrase)) return;
  const missing = phrase.match(
    /(?:^|\s)((?:under|below|up to|(?:my )?budget(?: is| of)?|within|for)(?: (?:unclear|unknown|unsure|₹|rs\.?|minutes?|mins?|servings?))?)$/
  );
  if (!missing) return;
  const cue = missing[1]!;
  return {
    text: phrase.slice(0, missing.index).trim(),
    pending: /^within|minutes?|mins?/.test(cue) ? "eta" : /^for/.test(cue) ? "servings" : "budget"
  };
}

export function interpret(
  raw: string,
  previous?: Recommendations,
  selection?: z.infer<typeof selectionSchema>
): Frame {
  let normalized = translate(raw);
  const mlNorm = normalizeMultilingualText(raw);
  const intent = turnIntent(normalized);
  const build = (route: Frame["route"], evidence: string, extra: Partial<Frame> = {}) =>
    frame.parse({
      normalized,
      intent,
      route,
      evidence,
      explicitAction: intent !== "read" && intent !== "clarify",
      constraints: {},
      ...extra
    });
  const ask = (question: string) =>
    build("clarify", "insufficient or conflicting evidence", {
      intent: "clarify",
      explicitAction: false,
      question
    });
  if (selection) {
    if (
      previous?.source !== selection.source ||
      !previous.items.some((i) => i.id === selection.dishId) ||
      normalized !== "select " + selection.dishId.toLowerCase()
    )
      return ask("This selection is no longer current. Which dish should I look up?");
    return build("select", "authenticated card", {
      intent: "add",
      explicitAction: true,
      reference: selection.source,
      dishId: selection.dishId,
      constraints: constraintsSchema.parse(previous.constraints)
    });
  }
  if (isCartViewRequest(raw)) {
    return build("view_cart", "multilingual view cart", {
      intent: "read",
      explicitAction: false
    });
  }
  if (hasModifiedApprovalCue(raw)) {
    const mlText = mlNorm.normalized;
    if (/\b(?:clear|empty|khali)\b|காலி|ಖಾಲಿ|ഒഴിവാക്കൂ/.test(mlText)) {
      return build("model", "modified approval clear", {
        intent: "clear",
        explicitAction: true
      });
    }
    const qty = extractMultilingualQuantityEdit(mlText);
    if (qty !== undefined) {
      return build("edit", "modified approval quantity", {
        intent: "set_quantity",
        quantity: qty,
        explicitAction: true
      });
    }
    const parsedLimits = constraintsSchema.safeParse(restrictions(mlText));
    return build("search", "modified approval constraint", {
      intent: "read",
      explicitAction: false,
      constraints: parsedLimits.success ? parsedLimits.data : {}
    });
  }
  if (intent === "cancel" || intent === "track") {
    const match = normalized.match(/^(?:cancel|track|where is) (?:my |the )?order(?: ([0-9a-f-]{36}))?\??$/);
    return !match || (match[1] && !z.string().uuid().safeParse(match[1]).success)
      ? ask("Which order ID should I use?")
      : build("order", "explicit lifecycle action", { orderId: match[1] });
  }
  const pasted = normalized.match(display);
  if (pasted) {
    const id = pasted[3]!.toUpperCase(),
      dish = byDish.get(id);
    if (
      !dish ||
      dish.name.toLowerCase() !== pasted[1]?.trim() ||
      byRestaurant.get(dish.restaurant_id)?.name.toLowerCase() !== pasted[2]?.trim()
    )
      return ask("The dish and restaurant don't match that ID. Which should I use?");
    return build("select", "catalogue display", {
      intent: "add",
      explicitAction: true,
      dishId: id,
      constraints: previous?.items.some((i) => i.id === id) ? previous.constraints : {}
    });
  }
  // Resolve only typed discovery slots. This stage never changes the action intent.
  const slot = intent === "read" ? discoverySlot(normalized, previous) : undefined;
  if (slot?.ambiguous) return ask("Is that a budget in rupees, a delivery time or a number of servings?");
  if (slot) normalized = slot.text;
  const correction = normalized.match(/^(?:no|not)\s+([^,]+),\s*(.+)$/);
  if (intent === "read" && correction && cuisines.some((c) => c.toLowerCase() === correction[1]))
    normalized = correction[2]!;
  const modifiers = extractModifiers(normalized);
  if (typeof modifiers === "string") return ask(modifiers);
  const { limits, stripped } = modifiers;
  if (mlNorm.detectedLang !== "en") {
    const mlConstraints = constraintsSchema.safeParse(restrictions(mlNorm.normalized));
    if (mlConstraints.success) {
      Object.assign(limits, mlConstraints.data);
    }
    if (/\b(?:same budget|wahi budget|adhe budget)\b/.test(mlNorm.normalized) && previous?.constraints) {
      const prevParsed = constraintsSchema.safeParse(previous.constraints);
      if (prevParsed.success && prevParsed.data.max_total !== undefined && limits.max_total === undefined) {
        limits.max_total = prevParsed.data.max_total;
      }
    }
  }
  if (intent === "clarify") return ask("Which dish would you like me to add or change?");
  if (
    intent === "read" &&
    /^(?:please\s+)?(?:view|show|check|open|see|what(?:'s| is)(?: in)?)\s+(?:my\s+|the\s+)?cart(?:\s+please)?[.?!]*$/i.test(
      normalized
    )
  ) {
    return build("view_cart", "explicit view cart");
  }
  if (intent === "preview")
    return Object.keys(limits).length
      ? ask("Which cart changes should I make before checkout?")
      : build("preview", "explicit review");
  const memory = /\busual\b|\bnormally (?:eat|order)\b/.test(normalized)
    ? "usual"
    : /\blast time\b/.test(normalized)
      ? "last"
      : /\bprevious (?:meal|dinner|order)\b/.test(normalized)
        ? "previous"
        : undefined;
  if (memory) {
    if (
      intent === "add" &&
      (memory !== "usual" || !/^(?:order|add|buy) (?:my |the )?usual(?: order)?$/.test(normalized))
    )
      return ask("Which previous dish and restrictions should I use?");
    return build("memory", "delivered history", {
      memory: intent === "add" ? "reorder" : memory,
      constraints: limits
    });
  }
  const mlQtyEdit = extractMultilingualQuantityEdit(mlNorm.normalized);
  if (mlQtyEdit !== undefined && (intent === "set_quantity" || mlNorm.detectedLang !== "en" || /\bplates?\b/i.test(normalized))) {
    return build("edit", "multilingual cart quantity", {
      intent: "set_quantity",
      quantity: mlQtyEdit,
      explicitAction: true
    });
  }
  if (intent === "set_quantity") {
    const q = normalized.match(/(?:make it|set quantity|change quantity)(?: to)? (\w+)$/)?.[1];
    const quantity = q ? numberOf(q) : NaN;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20 || Object.keys(limits).length)
      return ask("What exact quantity from 1 to 20 should I use?");
    return build("edit", "cart quantity", { quantity });
  }
  if (intent !== "read" && intent !== "add")
    return Object.keys(limits).length
      ? ask("Which restriction should I apply first?")
      : build("model", "scoped cart tool");
  const ids = normalized.match(/\bd\d{4}\b/g) ?? [];
  const id = ids[0]?.toUpperCase();
  const servings = stripped.match(/\bfor (\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/);
  const count =
    stripped.match(
      /^(?:please )?(?:order|add|buy|give me|get me)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/
    )?.[1] ?? servings?.[1];
  const quantity = count ? numberOf(count) : undefined;
  if (
    (quantity != null && (quantity < 1 || quantity > 20)) ||
    /\b(?:order|add|buy) (?:tow|too|zer[o0]|thre|tww?o[o]|fiv|\d+[a-z])\b/.test(normalized)
  )
    return ask("How many servings do you want?");
  const inherited = previous ? intersect(constraintsSchema.parse(previous.constraints), limits) : limits;
  if (id) {
    if (ids.length !== 1 || !byDish.has(id)) return ask("Which single catalogue dish ID should I use?");
    const select = intent === "add" || normalized === id.toLowerCase();
    if (
      select &&
      !/^(?:please )?(?:(?:order|add|select|pick|buy|choose) )?(?:(?:\d+|one|two|three|four|five) )?d\d{4}(?: to (?:the |my )?cart)?$/.test(
        clean(stripped.replace(dietary, " "))
      )
    )
      return ask("Should I add this dish by ID?");
    return build("select", "explicit dish ID", {
      dishId: id,
      quantity,
      intent: select ? "add" : "read",
      explicitAction: select,
      constraints: previous?.items.some((i) => i.id === id) ? inherited : limits
    });
  }
  const nearby = /\b(?:near|nearby|nearest|around me|close by)\b/.test(normalized);
  const tokens = " " + clean(normalized) + " ";
  const branch = [...branches].find(([name]) => tokens.includes(" " + name + " "))?.[1];
  const restaurant = branch?.id ?? normalized.match(/\br\d{3}\b/)?.[0]?.toUpperCase();
  const main = clean(
    stripped
      .replace(servings?.[0] ?? "", "")
      .replace(branch?.name.toLowerCase() ?? "", "")
      .replace(/\btiffins?\b/g, "breakfast")
      .replace(/\br\d{3}\b/, "")
      .replace(dietary, " ")
      .replace(fillers, " ")
  );
  const linked = link(main);
  const topic: NonNullable<Frame["search"]> = {};
  if (restaurant) topic.restaurant_id = restaurant;
  if (linked) {
    if (cuisines.includes(linked.name) && !restaurant) topic.cuisine = linked.name;
    else topic.query = linked.name;
  } else if (main === "breakfast") topic.cuisine = "South Indian";
  if (nearby && !restaurant) topic.sort = "distance";
  if (slot?.pending) {
    const prior = !main && !restaurant && !nearby ? previous : undefined;
    const search = prior?.filters ?? topic;
    if (main && !linked && main !== "breakfast")
      return ask("Which dish or cuisine should I use for that limit?");
    return build("clarify", "missing discovery parameter", {
      intent: "clarify",
      explicitAction: false,
      pending: slot.pending,
      search,
      constraints: prior ? inherited : limits,
      quantity: prior?.servings,
      question:
        slot.pending === "eta"
          ? "How many minutes can delivery take?"
          : slot.pending === "servings"
            ? "How many servings (1–20)?"
            : "What is your maximum budget in rupees?"
    });
  }
  const reference = resolveReference(normalized, intent, main, previous, restaurant, !!count);
  if (reference === "ambiguous")
    return {
      ...ask("Which recommendation should I use? Select a dish or give its ID."),
      reference: previous?.source
    };
  if (reference) {
    const action =
      !normalized.includes("?") && (intent === "add" || /^(?:the |that |this )/.test(normalized));
    return build("select", "unique previous candidate", {
      intent: action ? "add" : "read",
      explicitAction: action,
      dishId: reference.id,
      reference: previous?.source,
      constraints: inherited,
      quantity
    });
  }
  const follow =
    previous &&
    !restaurant &&
    !nearby &&
    !/\b(?:food|restaurants?|dinner|lunch|breakfast)\b/.test(normalized) &&
    ((!main && (Object.keys(limits).length > 0 || quantity !== undefined)) ||
      /^(?:other|another|cheaper|more)$/.test(main));
  const broad =
    /^(?:good|nice|tasty|delicious|yummy|popular|best|great|achha|accha|badhiya)$/.test(main) &&
    /\b(?:something|anything|food|craving|want|need|recommend|suggest|show)\b/.test(normalized);
  const generic =
    Object.keys(limits).length > 0 || nearby || /\b(?:breakfast|dinner|lunch)\b/.test(normalized);
  if (
    intent === "read" &&
    (linked || restaurant || broad || (generic && !main) || main === "breakfast" || follow)
  ) {
    const search = follow ? previous.filters : topic;
    // A replacement applies only to a temporary discovery ceiling. Persistent
    // profile and cart limits are intersected again in the shared service.
    const constraints = follow ? { ...inherited } : limits;
    if (follow && limits.max_total !== undefined) constraints.max_total = limits.max_total;
    if (follow && limits.max_eta !== undefined) constraints.max_eta = limits.max_eta;
    if (
      constraints.min_spice_level != null &&
      constraints.max_spice_level != null &&
      constraints.min_spice_level > constraints.max_spice_level
    )
      return ask("Should I replace the earlier minimum spice preference?");
    return build(
      "search",
      follow ? "refinement" : linked?.correction ? "unique fuzzy match" : "catalogue filters",
      {
        constraints,
        quantity: quantity ?? (follow ? previous.servings : undefined),
        search,
        assumption:
          slot?.assumption ??
          linked?.correction ??
          (main === "breakfast" ? "South Indian breakfast dishes" : undefined),
        reference: follow ? previous.source : undefined
      }
    );
  }
  if (intent === "read" && /^\d+$/.test(main))
    return ask("Does that number refer to a quantity, price or time?");
  if (
    intent === "read" &&
    main &&
    /^[a-z ]+$/.test(main) &&
    main.split(" ").length <= 2 &&
    !/[?]/.test(normalized) &&
    !/\b(?:find|show|recommend|suggest|cart|menu|order|hungry|help|hello|hi)\b/.test(normalized) &&
    !(previous && /\b(?:same|earlier|previous|budget|those|these|them)\b/.test(normalized))
  )
    return ask(
      restaurants.some((n) => n.toLowerCase().startsWith(main + " "))
        ? "Which restaurant branch did you mean?"
        : "Which catalogue dish or cuisine did you mean by “" + main + "”?"
    );
  const chooseOne =
    intent === "add" &&
    !restaurant &&
    !!limits.diet &&
    /\b(?:something|anything)\b/.test(stripped) &&
    !clean(main.replace(/\b(?:order|add|buy|get|give)\b/g, ""));
  const contextual =
    intent === "read" &&
    previous &&
    !restaurant &&
    /\b(?:similar|those|these|them|same|earlier|previous|it|that)\b/.test(normalized);
  return build("model", "validated tool interpretation", {
    constraints: contextual ? inherited : limits,
    reference: contextual ? previous.source : undefined,
    quantity,
    chooseOne,
    search: restaurant ? { restaurant_id: restaurant } : nearby ? { sort: "distance" } : undefined
  });
}
