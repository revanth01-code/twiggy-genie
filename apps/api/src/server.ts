import { buildApp } from "./app.js";
import { readEnvironment } from "./config/env.js";
import { disconnectDatabase } from "./config/prisma.js";
import { OrderSimulator, setActiveOrderSimulator } from "./simulator/order-simulator.js";

const env = readEnvironment();

async function start(): Promise<void> {
  if (!env.jwtSecret) {
    throw new Error("JWT_SECRET is required to start the API");
  }
  const app = await buildApp();
  const simulator = env.enableOrderSimulator ? new OrderSimulator() : null;
  setActiveOrderSimulator(simulator);
  if (simulator) await simulator.start();
  await app.listen({ port: env.port, host: "0.0.0.0" });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "shutting down");
    if (simulator) await simulator.stop();
    setActiveOrderSimulator(null);
    await app.close();
    await disconnectDatabase();
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

void start();
