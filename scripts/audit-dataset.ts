import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

type Restaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
};
type Dish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

const root = resolve(process.cwd(), "dataset");

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function load<T>(name: string): Promise<T[]> {
  return JSON.parse(await readFile(resolve(root, name), "utf8")) as T[];
}

async function main(): Promise<void> {
  const restaurants = await load<Restaurant>("restaurants.json");
  const dishes = await load<Dish>("dishes.json");
  const intents = await load<Record<string, unknown>>("intents.json");

  assert(restaurants.length === 120, `Expected 120 restaurants, got ${restaurants.length}`);
  assert(dishes.length === 3000, `Expected 3000 dishes, got ${dishes.length}`);
  assert(intents.length === 40, `Expected 40 intents, got ${intents.length}`);

  const restaurantIds = new Set(restaurants.map((item) => item.id));
  assert(restaurantIds.size === restaurants.length, "Restaurant IDs are not unique");
  assert(new Set(dishes.map((item) => item.id)).size === dishes.length, "Dish IDs are not unique");
  assert(dishes.every((dish) => restaurantIds.has(dish.restaurant_id)), "Dish has a missing restaurant");
  assert(dishes.every((dish) => Array.isArray(dish.allergens)), "Dish has missing allergen metadata");

  const cities = new Map<string, number>();
  for (const restaurant of restaurants) {
    cities.set(restaurant.city, (cities.get(restaurant.city) ?? 0) + 1);
  }
  assert(cities.size === 6, `Expected 6 cities, got ${cities.size}`);
  for (const count of cities.values()) {
    assert(count === 20, `Expected 20 restaurants per city, got ${count}`);
  }

  const restaurantFields = ["id", "name", "city", "cuisine", "description", "lat", "lng", "rating", "open_hours", "is_open", "price_band"];
  const dishFields = ["id", "restaurant_id", "name", "veg_type", "jain_friendly", "spice_level", "allergens", "price", "prep_minutes", "rating"];
  for (const restaurant of restaurants) {
    assert(restaurantFields.every((field) => Object.hasOwn(restaurant, field)), `Restaurant ${restaurant.id} is missing a supported field`);
  }
  for (const dish of dishes) {
    assert(dishFields.every((field) => Object.hasOwn(dish, field)), `Dish ${dish.id} is missing a supported field`);
  }

  const dietCounts = new Map<string, number>();
  for (const dish of dishes) {
    dietCounts.set(dish.veg_type, (dietCounts.get(dish.veg_type) ?? 0) + 1);
  }
  assert(dietCounts.has("veg") && dietCounts.has("egg") && dietCounts.has("nonveg"), "Missing dietary categories");

  const spice = dishes.map((dish) => dish.spice_level);
  const prices = dishes.map((dish) => dish.price);
  const prep = dishes.map((dish) => dish.prep_minutes);
  console.log(JSON.stringify({
    restaurants: restaurants.length,
    dishes: dishes.length,
    intents: intents.length,
    cities: Object.fromEntries(cities),
    openRestaurants: restaurants.filter((item) => item.is_open).length,
    closedRestaurants: restaurants.filter((item) => !item.is_open).length,
    dietaryCounts: Object.fromEntries(dietCounts),
    allergensComplete: dishes.every((dish) => Array.isArray(dish.allergens)),
    emptyAllergenArrays: dishes.filter((dish) => dish.allergens.length === 0).length,
    priceRange: [Math.min(...prices), Math.max(...prices)],
    prepRange: [Math.min(...prep), Math.max(...prep)],
    spiceRange: [Math.min(...spice), Math.max(...spice)]
  }, null, 2));
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
