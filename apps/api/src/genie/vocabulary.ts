import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Only immutable labels and identifiers. Eligibility, opening status and prices stay live.
const base = dirname(fileURLToPath(import.meta.url));
const folder = resolve(
  base,
  existsSync(resolve(base, "../../../../dataset/dishes.json"))
    ? "../../../../dataset"
    : "../../../../../dataset"
);
const read = (file: string): unknown => JSON.parse(readFileSync(resolve(folder, file + ".json"), "utf8"));
const locations = z
  .array(z.object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string() }))
  .parse(read("restaurants"));
const records = z
  .array(z.object({ id: z.string(), name: z.string(), restaurant_id: z.string() }))
  .parse(read("dishes"));
export const cuisines = [...new Set(locations.map((r) => r.cuisine))];
export const restaurants = [...new Set(locations.map((r) => r.name.replace(/ \d+$/, "")))];
export const dishes = [...new Set(records.map((d) => d.name.split(" (")[0]!))];
export const byDish = new Map(records.map((d) => [d.id, d]));
export const branches = new Map(locations.map((r) => [r.name.toLowerCase(), r]));
export const byRestaurant = new Map(locations.map((r) => [r.id, r]));
export function presentIn(city: string, filter: { query?: string; cuisine?: string }) {
  const q = filter.query?.toLowerCase();
  if (!q && !filter.cuisine) return true;
  return locations.some(
    (r) =>
      r.city === city &&
      (!filter.cuisine || filter.cuisine === r.cuisine) &&
      (!q ||
        r.name.toLowerCase().includes(q) ||
        records.some((d) => d.restaurant_id === r.id && d.name.toLowerCase().includes(q)))
  );
}
const phrases = new Set([...cuisines, ...restaurants, ...dishes]);
for (const name of dishes) {
  const parts = name.split(" ");
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j <= parts.length; j++) {
      const phrase = parts.slice(i, j).join(" ");
      if (!/^(?:veg|egg|masala|butter|regular|special|chaat)$/i.test(phrase)) phrases.add(phrase);
    }
}
export const terms = new Map([...phrases].map((n) => [n.toLowerCase(), n]));
