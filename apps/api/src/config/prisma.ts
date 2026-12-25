import dotenv from "dotenv";
import { resolve } from "node:path";
dotenv.config({ path: resolve(process.cwd(), ".env") });
dotenv.config({ path: resolve(process.cwd(), "../../.env") });
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { readEnvironment } from "./env.js";

const env = readEnvironment();
const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  allowExitOnIdle: false
});

// Opt-in local measurements. Release immediately, never return the connection.
export async function measureCheckout() {
  if(process.env.MCP_QUERY_TIMING!=="true")throw new Error("Timing mode required");
  const start=performance.now();
  const connection=await pool.connect();
  connection.release();
  return Math.round(performance.now()-start);
}

const adapter = new PrismaPg(pool);
export const prisma = new PrismaClient({ adapter, log: process.env.MCP_QUERY_TIMING === "true" ? [{ emit: "event", level: "query" }] : [] });

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  await pool.end();
}
