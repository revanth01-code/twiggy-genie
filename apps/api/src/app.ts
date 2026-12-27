import { speechRoutes } from "./routes/speech.js";
import dotenv from "dotenv";
import { resolve } from "node:path";
dotenv.config({ path: resolve(process.cwd(), ".env") });
dotenv.config({ path: resolve(process.cwd(), "../../.env") });
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import { readEnvironment } from "./config/env.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerMcpRoutes } from "./mcp/transport.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerEvalRoutes } from "./routes/eval.js";
import { registerRestaurantRoutes } from "./restaurants/restaurant.routes.js";
import { registerMenuRoutes } from "./menus/menu.routes.js";
import { registerCartRoutes } from "./cart/cart.routes.js";
import { CommerceError } from "./common/errors.js";
import { registerOrderRoutes } from "./orders/order.routes.js";
import { registerGenieRoutes } from "./genie/genie.routes.js";

export async function buildApp(): Promise<FastifyInstance> {
  const env = readEnvironment();
  const mcpDiagnosticsEnabled = process.env.MCP_DIAGNOSTICS === "true";
  const app = Fastify({
    // Bound public JSON before Zod or the MCP SDK traverses collections.
    bodyLimit: 64 * 1024,
    logger: env.nodeEnv === "development" || mcpDiagnosticsEnabled
      ? { level: "info", redact: ["req.headers.authorization"] }
      : false
  });

  app.addHook("onRequest", async (request, reply) => {
    if (request.url.split("?")[0] !== "/mcp") return;
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== new URL(env.frontendUrl).origin) {
      return reply.status(403).send({error:{code:"FORBIDDEN",message:"Untrusted MCP origin"}});
    }
  });
  await app.register(cors, {
    origin: env.frontendUrl,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"]
  });

  await app.register(jwt, {
    secret: env.jwtSecret ?? ""
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof CommerceError) {
      return reply.status(error.statusCode).send(error.toResponse());
    }
    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number" &&
      error.statusCode >= 400
        ? error.statusCode
        : 500;
    const rawErrorCode = typeof error === "object" && error !== null && "code" in error &&
      (typeof error.code === "string" || typeof error.code === "number")
      ? error.code
      : undefined;
    const errorCode = typeof rawErrorCode === "number" ||
      (typeof rawErrorCode === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(rawErrorCode))
      ? rawErrorCode
      : undefined;
    request.log.error({
      requestId: request.id,
      url: request.url,
      errorName: error instanceof Error ? error.name : "UnknownError",
      ...(errorCode !== undefined ? { errorCode } : {})
    }, "request failed");
    reply.status(statusCode).send({
      error: {
        code: statusCode === 401 ? "UNAUTHORIZED" : "INTERNAL_ERROR",
        message: statusCode === 401 ? "Authentication required" : "An unexpected error occurred"
      }
    });
  });

  await app.register(speechRoutes);
  await registerHealthRoutes(app);
  await registerAuthRoutes(app);
  if (env.enableEvalToken) await registerEvalRoutes(app);
  await registerRestaurantRoutes(app);
  await registerMenuRoutes(app);
  await registerCartRoutes(app);
  await registerOrderRoutes(app);
  await registerGenieRoutes(app);
  await registerMcpRoutes(app, env.jwtSecret);
  return app;
}
