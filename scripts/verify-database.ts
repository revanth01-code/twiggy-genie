import "dotenv/config";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../apps/api/src/generated/prisma/client.js";

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const pool = new Pool({ connectionString, max: 2, connectionTimeoutMillis: 10_000 });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    const [restaurants, dishes, openRestaurants, closedRestaurants] = await Promise.all([
      prisma.restaurant.count(),
      prisma.dish.count(),
      prisma.restaurant.count({ where: { isOpen: true } }),
      prisma.restaurant.count({ where: { isOpen: false } })
    ]);
    const dishCounts = await prisma.dish.groupBy({
      by: ["restaurantId"],
      _count: { _all: true }
    });
    const restaurantsWithWrongDishCount =
      dishCounts.length !== 120 ||
      dishCounts.some((row) => row._count._all !== 25);
    if (restaurants !== 120 || dishes !== 3000 || openRestaurants !== 111 || closedRestaurants !== 9) {
      throw new Error("Database catalogue counts do not match the audited dataset");
    }
    if (restaurantsWithWrongDishCount) {
      throw new Error("Database catalogue relationships do not match the audited dataset");
    }
    console.log(JSON.stringify({ restaurants, dishes, openRestaurants, closedRestaurants, dishesPerRestaurant: 25 }));
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Database verification failed");
  process.exitCode = 1;
});
