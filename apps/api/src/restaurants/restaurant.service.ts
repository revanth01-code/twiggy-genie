import { z } from "zod";
import { ALLOWED_DIETS, CITY_FALLBACK_COORDINATES } from "@twiggy/shared";
import { prisma } from "../config/prisma.js";
import { haversineDistanceKm } from "../delivery/distance.js";
import { estimatedEtaMinutes } from "../delivery/eta.service.js";
import { CommerceError } from "../common/errors.js";
import { effectiveDiet, effectiveExclusions } from "../safety/safety.service.js";
import type { SafetyUser, CartConstraints } from "../safety/safety.service.js";

export const restaurantSearchSchema = z.object({
  city: z.string().optional(),
  query: z.string().trim().max(100).optional(),
  cuisine: z.string().trim().max(100).optional(),
  diet: z.enum(ALLOWED_DIETS).optional(),
  max_price: z.coerce.number().int().positive().max(100000).optional(),
  min_rating: z.coerce.number().finite().min(0).max(5).optional(),
  max_eta: z.coerce.number().int().positive().optional(),
  min_spice_level: z.coerce.number().int().min(0).max(5).optional(),
  max_spice_level: z.coerce.number().int().min(0).max(5).optional(),
  excluded_allergens: z.string().optional(),
  open_only: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(20),
  sort: z.enum(["rating", "distance", "price", "eta", "name"]).default("rating")
});

export async function searchRestaurants(
  user: SafetyUser,
  rawFilters: Record<string, unknown>,
  activeConstraints?: CartConstraints
) {
  const parsed = restaurantSearchSchema.parse(rawFilters);
  if (parsed.min_spice_level !== undefined &&
      parsed.max_spice_level !== undefined &&
      parsed.min_spice_level > parsed.max_spice_level) {
    throw new CommerceError("VALIDATION_ERROR", "min_spice_level cannot exceed max_spice_level");
  }
  const city = parsed.city ?? user.city;
  const normalizedExcluded = parsed.excluded_allergens
    ? parsed.excluded_allergens.split(",").map((value) => value.trim()).filter(Boolean)
    : [];
  const constraints: CartConstraints = {
    ...activeConstraints,
    diet: parsed.diet ?? activeConstraints?.diet,
    excludedAllergens: [
      ...(activeConstraints?.excludedAllergens ?? []),
      ...normalizedExcluded
    ],
    maxBudgetPaise: parsed.max_price
      ? parsed.max_price * 100
      : activeConstraints?.maxBudgetPaise
  };
  if (parsed.max_eta !== undefined) {
    constraints.maxEtaMinutes = parsed.max_eta;
  }
  if (parsed.min_spice_level !== undefined) constraints.minSpiceLevel = parsed.min_spice_level;
  if (parsed.max_spice_level !== undefined) constraints.maxSpiceLevel = parsed.max_spice_level;

  const effectiveDietValue = effectiveDiet(user, constraints);
  const exclusions = effectiveExclusions(user, constraints);
  const userLocation = user.latitude !== null && user.longitude !== null
    ? { latitude: user.latitude, longitude: user.longitude }
    : CITY_FALLBACK_COORDINATES[city as keyof typeof CITY_FALLBACK_COORDINATES];

  const dishFilters: Record<string, unknown> = {
    ...(effectiveDietValue === "veg" ? { vegType: "veg" } : {}),
    ...(effectiveDietValue === "jain" ? { vegType: "veg", jainFriendly: true } : {}),
    ...(effectiveDietValue === "eggetarian" ? { vegType: { in: ["veg", "egg"] } } : {}),
    ...(parsed.min_rating !== undefined ? { rating: { gte: parsed.min_rating } } : {}),
    ...(parsed.max_price !== undefined ? { pricePaise: { lte: parsed.max_price * 100 } } : {}),
    spiceLevel: { gte: constraints.minSpiceLevel, lte: constraints.maxSpiceLevel },

  };

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city,
      ...(parsed.cuisine ? { cuisine: { contains: parsed.cuisine, mode: "insensitive" } } : {}),
      ...(parsed.open_only !== "false" ? { isOpen: true } : {}),
      ...(parsed.query ? {
        OR: [
          { name: { contains: parsed.query, mode: "insensitive" } },
          { dishes: { some: { ...dishFilters,name:{contains:parsed.query,mode:"insensitive"} } } }
        ]
      } : {}),
      ...(parsed.min_rating !== undefined ? { rating: { gte: parsed.min_rating } } : {}),
      dishes: { some: dishFilters }
    },
    include: {
      dishes: {
        where: {
          ...dishFilters
        },
        orderBy: [{ pricePaise: "asc" }, { id: "asc" }],
        take: 50
      }
    }
  });

  const candidates = restaurants
    .map((restaurant) => {
      const eligibleDishes = restaurant.dishes.filter((dish) =>
        (!parsed.query||restaurant.name.toLowerCase().includes(parsed.query.toLowerCase())||dish.name.toLowerCase().includes(parsed.query.toLowerCase())) &&
        !exclusions.some((allergen) => dish.allergens.includes(allergen)) &&
        (constraints.maxEtaMinutes === undefined || estimatedEtaMinutes(restaurant.latitude, restaurant.longitude,
          userLocation.latitude, userLocation.longitude, dish.prepMinutes) <= constraints.maxEtaMinutes)
      );
      if (eligibleDishes.length === 0) return null;
      const distance = haversineDistanceKm(
        restaurant.latitude,
        restaurant.longitude,
        userLocation.latitude,
        userLocation.longitude
      );
      const fastestDish = eligibleDishes.reduce((fastest, dish) =>
        dish.prepMinutes < fastest.prepMinutes ? dish : fastest
      );
      const eta = estimatedEtaMinutes(
        restaurant.latitude,
        restaurant.longitude,
        userLocation.latitude,
        userLocation.longitude,
        fastestDish.prepMinutes
      );
      if (constraints.maxEtaMinutes !== undefined && eta > constraints.maxEtaMinutes) return null;
      return {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        rating: restaurant.rating,
        isOpen: restaurant.isOpen,
        priceBand: restaurant.priceBand,
        distanceKm: Math.round(distance * 100) / 100,
        minimumEligibleDishPricePaise: eligibleDishes[0]?.pricePaise ?? 0,
        estimatedFastestEligibleEtaMinutes: eta,
        eligibleDishCount: eligibleDishes.length,
        eligibleDishSummaries: eligibleDishes.slice(0, 5).map((dish) => ({
          id: dish.id,
          name: dish.name,
          vegType: dish.vegType,
          pricePaise: dish.pricePaise,
          prepMinutes: dish.prepMinutes,
          estimatedEtaMinutes: estimatedEtaMinutes(restaurant.latitude,restaurant.longitude,userLocation.latitude,userLocation.longitude,dish.prepMinutes),
          rating: dish.rating
        }))
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const sorted = candidates.sort((a, b) => {
    let primary = 0;
    if (parsed.sort === "rating") primary = b.rating - a.rating;
    if (parsed.sort === "distance") primary = a.distanceKm - b.distanceKm;
    if (parsed.sort === "price") primary = a.minimumEligibleDishPricePaise - b.minimumEligibleDishPricePaise;
    if (parsed.sort === "eta") primary = a.estimatedFastestEligibleEtaMinutes - b.estimatedFastestEligibleEtaMinutes;
    if (parsed.sort === "name") primary = a.name.localeCompare(b.name);
    return primary || a.id.localeCompare(b.id);
  });
  const offset = (parsed.page - 1) * parsed.limit;
  return {
    items: sorted.slice(offset, offset + parsed.limit),
    page: parsed.page,
    limit: parsed.limit,
    total: sorted.length,
    estimatedLocationUsed: user.latitude === null || user.longitude === null
  };
}
