import { cuisines, dishes, restaurants } from "./vocabulary.js";
import { allergenAliases } from "@twiggy/shared";

const aliases = new Map(
  Object.entries({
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
const labels = [...new Set([...cuisines, ...dishes, ...restaurants, ...aliases.values()])];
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
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!।]+$/, "")
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 2406))
    .replace(/^(?:bhai|भाई)[, ]+/, "")
    .replace(/(?:₹|rs\.? |inr )(\d+) (ke andar|के अंदर)/g, "$1 $2")
    .replace(/शाकाहारी|वेज/g, "veg")
    .replace(/जैन/g, "jain")
    .replace(/मूंगफली|moongfali/g, "peanut")
    .replace(
      /(?:peanuts?|dairy|gluten|soy|eggs?|shellfish) (?:nahi chahiye|नहीं चाहिए)/g,
      (s) => "no " + s.split(" ")[0]
    )
    .replace(/(?:thoda kam teekha chahiye|थोड़ा कम तीखा चाहिए)/g, "less spicy")
    .replace(/तीखा|teekha/g, "spicy")
    .replace(/(\d+) *(?:rupaye |rupees |रुपये )?(?:ke andar|के अंदर)/g, "under $1")
    .replace(/(\d+) *(?:minute|मिनट) (?:mein|में)/g, "within $1 minutes")
    .replace(/^(.*) (?:mangwa do|मंगवा दो)$/, "order $1")
    .replace(/kuch|कुछ/g, "something")
    .replace(/^(?:isko do kar do|इसको दो कर दो)$/, "make it 2")
    .replace(/^(?:mera usual order batao|मेरा usual ऑर्डर बताओ)$/, "my usual")
    .replace(/,? (?:food )?(?:suggest karo|सुझाओ)$/, "")
    .trim();
}

export function interpret(text: string): {
  question?: string;
  search?: Record<string, unknown>;
  assumption?: string;
} {
  if (/^(?:cancel|track) (?:my |the )?order [a-f0-9-]{36}$/.test(text)) return {};
  if (
    /\b(?:n[o0]t?|without|excluding|avoid|except)\s+(?:[a-z]+ ){0,2}(?:and|or|,)\s*(?:peanuts?|nuts?|tree|dairy|soy|eggs?|milk|gluten|shellfish)\b|\b(?:n0|nott|wthout|dont|nahin|vegg|jann|join|nhi|not|don’t)\b/.test(
      text
    )
  )
    return { question: "Which ingredients or dishes should I exclude?" };
  if (
    /\b(?:order|add|make it|set quantity|buy)\s+(?:tow|too|thr{1,2}e|fone|fiv|zero|\d+[.,]\d+)\b|\b(?:min|minutes?)\b/.test(
      text.replace(/within \d+ min(?:utes?)?s?/g, "")
    )
  )
    return { question: "What exact quantity or delivery time do you need?" };
  if (
    /\b(?:no|without|except|minus)\b/.test(
      text.replace(/\b(?:no|without) (peanuts?|tree nuts|dairy|milk|soy|gluten|eggs?|shellfish)\b/g, "")
    ) ||
    /\b(?:no|without) [a-z]+,\s*(?!under|within|spicy|jain|veg|no |without )(?:[a-z]*nuts?|dairy|soy|eggs?|milk|gluten|shellfish)\b/.test(
      text
    )
  )
    return { question: "Which exact ingredients should I exclude?" };
  const limits = text.match(/\b(?:under|up to|budget)\b/g);
  if (
    (limits?.length ?? 0) > 1 ||
    /\b(?:under|within|budget|up to)\s*(?:₹|rs\.?|inr)?\s*0+\b|\b(?:within)\s+\d+(?!\d)(?!\s*min)|\d[,.]\d|(?:₹|rs\.? |inr )\s*\d/i.test(
      text.replace(/(?:under|up to|budget(?: of)?)\s*(?:₹|rs\.?|inr)\s*\d+\b(?![,.]\d)/g, "")
    )
  )
    return { question: "What exact budget in rupees or ETA in minutes should I use?" };
  const unclear = {
    question: "Which exact diet, exclusion, quantity or limit should I use?"
  };
  const words = text.split(/[^a-z0-9]+/);
  if (
    /\b(?:under|within|budget|up to)$/.test(text) ||
    words.some(
      (w) => w.length >= 3 && !protectedWords.includes(w) && protectedWords.some((t) => distance(w, t) === 1)
    ) ||
    /\b(?:vegan|kosher|halal|not|nahi|except|avoid|allergic|allergy|free|don't|never|mat|confirm|non[- ]?veg)\b|नहीं|कन्फर्म|\d+[a-z]+(?![a-z])/i.test(
      text.replace(/\d+ *(?:mins?|minutes?)\b/g, "")
    ) ||
    /\b(?:under|within|budget(?: of)?|up to)\s*(?:₹|rs\.?|inr)?\s*(?!\d)\S/i.test(
      text.replace(/(?:under|within|budget(?: of)?|up to)\s*(?:₹|rs\.?|inr)?\s*\d+\b(?![.,]\d)/gi, "")
    ) ||
    /\b(?:no|without) (?!peanuts?\b|tree nuts\b|dairy\b|milk\b|soy\b|gluten\b|eggs?\b|shellfish\b)/.test(text)
  )
    return unclear;
  const core = text
    .replace(/^(?:suggest|recommend|find me) (?!a |an )/, "")
    .replace(/\b(?:no|without) (peanuts?|tree nuts|dairy|milk|soy|gluten|eggs?|shellfish)\b/g, " ")
    .replace(/\b(?:under|budget(?: of)?|up to)\s*(?:rs\.?|₹|inr)?\s*\d+|\bwithin \d+ min(?:utes?)?s?/g, " ")
    .replace(/\b(?:veg(?:etarian)?|eggetarian|jain|less spicy|spicy)\b/g, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!core && text) return { search: {} };
  if (text.startsWith("suggest something")) return {};
  if (
    !core ||
    core.length > 45 ||
    /^(?:order|add|show|recommend|find|suggest|what|which|can|could|would|preview|track|cancel|make|change|replace|swap|remove|clear|set|checkout|buy|my|do|something|please|yes|tell|where|i|give|help|check|is|how|any|are|get)\b|[0-9?]/.test(
      core
    )
  )
    return {};
  const exact = aliases.get(core) ?? labels.find((n) => n.toLowerCase() === core);
  const ranked = exact
    ? []
    : labels.map((name) => ({ name, d: distance(core, name.toLowerCase()) })).sort((a, b) => a.d - b.d);
  const best = ranked[0];
  const name =
    exact ??
    (best && best.d <= (core.length >= 14 ? 2 : core.length >= 5 ? 1 : 0) && best.d < (ranked[1]?.d ?? 3)
      ? best.name
      : undefined);
  if (!name) {
    if (restaurants.some((n) => n.toLowerCase().startsWith(core + " ")) || (best && best.d <= 2))
      return { question: "Which exact restaurant or dish did you mean?" };
    return /^[a-z ]{3,}$/.test(core) && core.split(" ").length <= 3
      ? {
          question: "Which dish or cuisine should I look for in the catalogue?"
        }
      : {};
  }
  return {
    search: cuisines.includes(name) ? { cuisine: name } : { query: name },
    assumption: core === name.toLowerCase() ? undefined : name
  };
}

export function exclusions(message: string) {
  return [
    ...message
      .toLowerCase()
      .matchAll(/\b(?:no|without) (peanuts?|tree nuts|dairy|milk|soy|gluten|eggs?|shellfish)\b/g)
  ].map((m) => allergenAliases[m[1]!]!);
}
