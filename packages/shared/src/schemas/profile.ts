import { z } from "zod";
import { ALLOWED_DIETS } from "../constants/diets.js";

export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune"
] as const;

export const CANONICAL_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish"
] as const;

export const CITY_FALLBACK_COORDINATES = {
  Bengaluru: { latitude: 12.96801, longitude: 77.58710 },
  Mumbai: { latitude: 19.05897, longitude: 72.87822 },
  Delhi: { latitude: 28.62248, longitude: 77.21457 },
  Hyderabad: { latitude: 17.38923, longitude: 78.48036 },
  Chennai: { latitude: 13.06893, longitude: 80.27467 },
  Pune: { latitude: 18.51159, longitude: 73.87447 }
} as const;

export const allergenAliases: Record<string, (typeof CANONICAL_ALLERGENS)[number]> = {
  peanut: "peanut",
  peanuts: "peanut",
  tree_nut: "tree_nut",
  "tree nuts": "tree_nut",
  treeNut: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  gluten: "gluten",
  soy: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish"
};

export function normalizeCity(value: string): (typeof SUPPORTED_CITIES)[number] {
  const normalized = value.trim().toLowerCase();
  const city = SUPPORTED_CITIES.find((item) => item.toLowerCase() === normalized);
  if (!city) throw new Error(`Unsupported city: ${value}`);
  return city;
}

export function normalizeAllergens(values: string[]): (typeof CANONICAL_ALLERGENS)[number][] {
  const normalized = values.map((value) => {
    const key = value.trim().replace(/[- ]+/g, " ").toLowerCase();
    const canonical = allergenAliases[key] ?? allergenAliases[value.trim()];
    if (typeof canonical !== "string") throw new Error(`Unsupported allergen: ${value}`);
    return canonical;
  });
  return [...new Set(normalized)];
}

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  city: z.string().transform(normalizeCity),
  address: z.string().trim().min(1).max(500).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  diet: z.enum(ALLOWED_DIETS),
  allergens: z.array(z.string()).transform(normalizeAllergens).default([]),
  budget: z.number().int().positive().max(10_000_000)
});
