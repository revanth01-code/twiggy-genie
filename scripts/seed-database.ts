import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, VegType } from "../apps/api/src/generated/prisma/client.js";
import { z } from "zod";

const restaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  rating: z.number().finite(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int()
});

const dishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().finite()
});

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 10_000 });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    const restaurantsRaw = JSON.parse(await readFile(resolve("dataset/restaurants.json"), "utf8")) as unknown;
    const dishesRaw = JSON.parse(await readFile(resolve("dataset/dishes.json"), "utf8")) as unknown;
    const restaurants = z.array(restaurantSchema).parse(restaurantsRaw);
    const dishes = z.array(dishSchema).parse(dishesRaw);

    await prisma.restaurant.createMany({
      data: restaurants.map((item) => ({
        id: item.id,
        name: item.name,
        city: item.city,
        cuisine: item.cuisine,
        description: item.description,
        latitude: item.lat,
        longitude: item.lng,
        rating: item.rating,
        openHours: item.open_hours,
        isOpen: item.is_open,
        priceBand: item.price_band
      })),
      skipDuplicates: true
    });

    await prisma.dish.createMany({
      data: dishes.map((item) => ({
        id: item.id,
        restaurantId: item.restaurant_id,
        name: item.name,
        vegType: item.veg_type as VegType,
        jainFriendly: item.jain_friendly,
        spiceLevel: item.spice_level,
        allergens: item.allergens,
        pricePaise: item.price * 100,
        prepMinutes: item.prep_minutes,
        rating: item.rating
      })),
      skipDuplicates: true
    });

    console.log(`Seeded or preserved ${restaurants.length} restaurants and ${dishes.length} dishes`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Dataset seed failed");
  process.exitCode = 1;
});
