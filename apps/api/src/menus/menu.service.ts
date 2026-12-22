import { z } from "zod";
import { ALLOWED_DIETS, CITY_FALLBACK_COORDINATES } from "@twiggy/shared";
import { prisma } from "../config/prisma.js";
import { CommerceError } from "../common/errors.js";
import { estimatedEtaMinutes } from "../delivery/eta.service.js";
import { validateAllergens, validateDiet } from "../safety/safety.service.js";
import type { SafetyUser, CartConstraints } from "../safety/safety.service.js";

export const menuSearchSchema = z.object({
  query: z.string().trim().max(100).optional(),
  diet: z.enum(ALLOWED_DIETS).optional(),
  jain_friendly: z.enum(["true", "false"]).optional(),
  min_spice_level: z.coerce.number().int().min(0).max(5).optional(),
  max_spice_level: z.coerce.number().int().min(0).max(5).optional(),
  excluded_allergens: z.string().optional(),
  max_price: z.coerce.number().int().positive().optional(),
  min_rating: z.coerce.number().finite().min(0).max(5).optional(),
  max_eta: z.coerce.number().int().positive().optional(),
  include_ineligible: z.enum(["true", "false"]).default("false"),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(25)
});

export async function getRestaurant(user: SafetyUser, restaurantId: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId }
  });
  if (!restaurant) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", "Restaurant not found", 404, { restaurantId });
  }
  return restaurant;
}

function userLocation(user: SafetyUser) {
  if (user.latitude !== null && user.longitude !== null) {
    return { latitude: user.latitude, longitude: user.longitude, estimated: false };
  }
  const fallback = CITY_FALLBACK_COORDINATES[user.city as keyof typeof CITY_FALLBACK_COORDINATES];
  return fallback
    ? { ...fallback, estimated: true }
    : { latitude: 0, longitude: 0, estimated: true };
}

export async function getMenu(
  user: SafetyUser,
  restaurantId: string,
  rawFilters: Record<string, unknown>,
  activeConstraints?: CartConstraints
) {
  const restaurant = await getRestaurant(user, restaurantId);
  if (user.city !== restaurant.city) {
    throw new CommerceError("CITY_MISMATCH", "Restaurant is outside the user's city", 409, {
      userCity: user.city,
      restaurantCity: restaurant.city
    });
  }
  const parsed = menuSearchSchema.parse(rawFilters);
  if (parsed.min_spice_level !== undefined &&
      parsed.max_spice_level !== undefined &&
      parsed.min_spice_level > parsed.max_spice_level) {
    throw new CommerceError("VALIDATION_ERROR", "min_spice_level cannot exceed max_spice_level");
  }
  const extraExclusions = parsed.excluded_allergens
    ? parsed.excluded_allergens.split(",").map((value) => value.trim()).filter(Boolean)
    : [];
  const constraints: CartConstraints = {
    ...activeConstraints,
    diet: parsed.diet ?? activeConstraints?.diet,
    excludedAllergens: [
      ...(activeConstraints?.excludedAllergens ?? []),
      ...extraExclusions
    ],
    maxEtaMinutes: parsed.max_eta ?? activeConstraints?.maxEtaMinutes,
    minSpiceLevel: parsed.min_spice_level ?? activeConstraints?.minSpiceLevel,
    maxSpiceLevel: parsed.max_spice_level ?? activeConstraints?.maxSpiceLevel,
    maxBudgetPaise: parsed.max_price
      ? parsed.max_price * 100
      : activeConstraints?.maxBudgetPaise
  };
  const location = userLocation(user);
  const dishes = await prisma.dish.findMany({
    where: {
      restaurantId,
      ...(parsed.query ? { name: { contains: parsed.query, mode: "insensitive" } } : {}),
      ...(parsed.jain_friendly !== undefined ? { jainFriendly: parsed.jain_friendly === "true" } : {}),
      ...(constraints.minSpiceLevel !== undefined ? { spiceLevel: { gte: constraints.minSpiceLevel } } : {}),
      ...(constraints.maxSpiceLevel !== undefined ? { spiceLevel: { lte: constraints.maxSpiceLevel } } : {}),
      ...(parsed.max_price !== undefined ? { pricePaise: { lte: parsed.max_price * 100 } } : {}),
      ...(parsed.min_rating !== undefined ? { rating: { gte: parsed.min_rating } } : {})
    },
    orderBy: [{ id: "asc" }]
  });
  const items = dishes.map((dish) => {
    const eta = estimatedEtaMinutes(
      restaurant.latitude,
      restaurant.longitude,
      location.latitude,
      location.longitude,
      dish.prepMinutes
    );
    const reasons: string[] = [];
    try {
      validateDiet(user, { ...dish, restaurant: { isOpen: restaurant.isOpen, city: restaurant.city } }, constraints);
    } catch (error) {
      if (error instanceof CommerceError) reasons.push(error.code);
    }
    try {
      validateAllergens(user, { ...dish, restaurant: { isOpen: restaurant.isOpen, city: restaurant.city } }, constraints);
    } catch (error) {
      if (error instanceof CommerceError) reasons.push(error.code);
    }
    if (!restaurant.isOpen) reasons.push("RESTAURANT_CLOSED");
    if (constraints.maxEtaMinutes !== undefined && eta > constraints.maxEtaMinutes) reasons.push("ETA_EXCEEDED");
    const eligible = reasons.length === 0;
    return {
      id: dish.id,
      restaurantId: dish.restaurantId,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      pricePaise: dish.pricePaise,
      prepMinutes: dish.prepMinutes,
      rating: dish.rating,
      estimatedEtaMinutes: eta,
      eligibility: eligible ? "eligible" : "ineligible",
      ineligibleReasons: eligible ? undefined : reasons
    };
  }).filter((dish) =>
    parsed.include_ineligible === "true" || dish.eligibility === "eligible"
  );
  const offset = (parsed.page - 1) * parsed.limit;
  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      isOpen: restaurant.isOpen,
      openHours: restaurant.openHours
    },
    items: items.slice(offset, offset + parsed.limit),
    page: parsed.page,
    limit: parsed.limit,
    total: items.length,
    estimatedLocationUsed: location.estimated
  };
}

export async function searchDishes(
  user: SafetyUser,
  rawFilters: Record<string, unknown>,
  activeConstraints?: CartConstraints
) {
  const parsed = menuSearchSchema.parse(rawFilters);
  const extraExclusions = parsed.excluded_allergens
    ? parsed.excluded_allergens.split(",").map((value) => value.trim()).filter(Boolean)
    : [];
  const constraints: CartConstraints = {
    ...activeConstraints,
    diet: parsed.diet ?? activeConstraints?.diet,
    excludedAllergens: [
      ...(activeConstraints?.excludedAllergens ?? []),
      ...extraExclusions
    ],
    maxEtaMinutes: parsed.max_eta ?? activeConstraints?.maxEtaMinutes,
    minSpiceLevel: parsed.min_spice_level ?? activeConstraints?.minSpiceLevel,
    maxSpiceLevel: parsed.max_spice_level ?? activeConstraints?.maxSpiceLevel,
    maxBudgetPaise: parsed.max_price
      ? parsed.max_price * 100
      : activeConstraints?.maxBudgetPaise
  };
  const location = userLocation(user);
  const dishes = await prisma.dish.findMany({
    where: {
      restaurant: { city: user.city, ...(parsed.query ? {
        OR: [
          { name: { contains: parsed.query, mode: "insensitive" } },
          { dishes: { some: { name: { contains: parsed.query, mode: "insensitive" } } } }
        ]
      } : {}) },
      ...(parsed.query ? { name: { contains: parsed.query, mode: "insensitive" } } : {}),
      ...(parsed.jain_friendly !== undefined ? { jainFriendly: parsed.jain_friendly === "true" } : {}),
      ...(constraints.minSpiceLevel !== undefined ? { spiceLevel: { gte: constraints.minSpiceLevel } } : {}),
      ...(constraints.maxSpiceLevel !== undefined ? { spiceLevel: { lte: constraints.maxSpiceLevel } } : {}),
      ...(parsed.max_price !== undefined ? { pricePaise: { lte: parsed.max_price * 100 } } : {}),
      ...(parsed.min_rating !== undefined ? { rating: { gte: parsed.min_rating } } : {})
    },
    include: { restaurant: true },
    orderBy: [{ id: "asc" }]
  });
  const items = dishes.map((dish) => {
    const eta = estimatedEtaMinutes(
      dish.restaurant.latitude,
      dish.restaurant.longitude,
      location.latitude,
      location.longitude,
      dish.prepMinutes
    );
    const reasons: string[] = [];
    try {
      validateDiet(user, { ...dish, restaurant: dish.restaurant }, constraints);
    } catch (error) {
      if (error instanceof CommerceError) reasons.push(error.code);
    }
    try {
      validateAllergens(user, { ...dish, restaurant: dish.restaurant }, constraints);
    } catch (error) {
      if (error instanceof CommerceError) reasons.push(error.code);
    }
    if (!dish.restaurant.isOpen) reasons.push("RESTAURANT_CLOSED");
    if (constraints.maxEtaMinutes !== undefined && eta > constraints.maxEtaMinutes) reasons.push("ETA_EXCEEDED");
    return {
      id: dish.id,
      restaurantId: dish.restaurantId,
      restaurantName: dish.restaurant.name,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      pricePaise: dish.pricePaise,
      prepMinutes: dish.prepMinutes,
      rating: dish.rating,
      estimatedEtaMinutes: eta,
      eligibility: reasons.length === 0 ? "eligible" : "ineligible",
      ineligibleReasons: reasons.length === 0 ? undefined : reasons
    };
  }).filter((dish) =>
    parsed.include_ineligible === "true" || dish.eligibility === "eligible"
  );
  const offset = (parsed.page - 1) * parsed.limit;
  return {
    items: items.slice(offset, offset + parsed.limit),
    page: parsed.page,
    limit: parsed.limit,
    total: items.length,
    estimatedLocationUsed: location.estimated
  };
}

export async function getDish(user: SafetyUser, dishId: string) {
  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true }
  });
  if (!dish) {
    throw new CommerceError("DISH_NOT_FOUND", "Dish not found", 404, { dishId });
  }
  if (user.city !== dish.restaurant.city) {
    throw new CommerceError("CITY_MISMATCH", "Dish is outside the user's city", 409, {
      userCity: user.city,
      restaurantCity: dish.restaurant.city
    });
  }
  const location = userLocation(user);
  const eta = estimatedEtaMinutes(
    dish.restaurant.latitude,
    dish.restaurant.longitude,
    location.latitude,
    location.longitude,
    dish.prepMinutes
  );
  const reasons: string[] = [];
  try {
    validateDiet(user, { ...dish, restaurant: dish.restaurant });
  } catch (error) {
    if (error instanceof CommerceError) reasons.push(error.code);
  }
  try {
    validateAllergens(user, { ...dish, restaurant: dish.restaurant });
  } catch (error) {
    if (error instanceof CommerceError) reasons.push(error.code);
  }
  if (!dish.restaurant.isOpen) reasons.push("RESTAURANT_CLOSED");
  return {
    id: dish.id,
    restaurantId: dish.restaurantId,
    name: dish.name,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    allergens: dish.allergens,
    pricePaise: dish.pricePaise,
    prepMinutes: dish.prepMinutes,
    rating: dish.rating,
    estimatedEtaMinutes: eta,
    estimatedLocationUsed: location.estimated,
    eligibility: reasons.length === 0 ? "eligible" : "ineligible",
    ineligibleReasons: reasons.length === 0 ? undefined : reasons,
    restaurant: {
      id: dish.restaurant.id,
      name: dish.restaurant.name,
      isOpen: dish.restaurant.isOpen
    }
  };
}
