import {closeOrderStreams} from "./orders/order-events.js";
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
  const simulator = env.enableOrderSimulator
    ? new OrderSimulator(undefined, (diagnostic) => {
      if (diagnostic.event.includes("failed") || diagnostic.event.endsWith("exhausted")) {
        app.log.warn(diagnostic, "order simulator diagnostic");
      } else {
        app.log.info(diagnostic, "order simulator diagnostic");
      }
    })
    : null;
  setActiveOrderSimulator(simulator);
  await app.listen({ port: env.port, host: "0.0.0.0" });
  if (simulator) {
    void simulator.start().catch((error: unknown) => {
      app.log.warn({
        errorName: error instanceof Error ? error.name : "UnknownError"
      }, "Order simulator startup failed");
    });
  }

  let shuttingDown = false;
  const shutdownStage = async (operation: string, action: () => Promise<void>): Promise<boolean> => {
    const startedAt = performance.now();
    app.log.info({ operation, event: "started" }, "application shutdown diagnostic");
    try {
      await action();
      app.log.info({
        operation,
        event: "completed",
        elapsedMs: Math.round(performance.now() - startedAt)
      }, "application shutdown diagnostic");
      return true;
    } catch (error) {
      app.log.error({
        operation,
        event: "failed",
        elapsedMs: Math.round(performance.now() - startedAt),
        errorName: error instanceof Error ? error.name : "UnknownError"
      }, "application shutdown diagnostic");
      return false;
    }
  };
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const startedAt = performance.now();
    app.log.info({ signal, event: "started" }, "application shutdown");
    closeOrderStreams();
    const simulatorStopped = simulator
      ? await shutdownStage("order_simulator", () => simulator.stop())
      : true;
    setActiveOrderSimulator(null);
    const listenerClosed = await shutdownStage("http_listener", () => app.close());
    const databaseClosed = await shutdownStage("database_pool", disconnectDatabase);
    if (!simulatorStopped || !listenerClosed || !databaseClosed) {
      app.log.error({
        signal,
        event: "failed",
        elapsedMs: Math.round(performance.now() - startedAt)
      }, "application shutdown");
      process.exitCode = 1;
      return;
    }
    app.log.info({
      signal,
      event: "completed",
      elapsedMs: Math.round(performance.now() - startedAt)
    }, "application shutdown");
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

void start();
