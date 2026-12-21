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

export async function buildApp(): Promise<FastifyInstance> {
  const env = readEnvironment();
  const app = Fastify({
    logger: env.nodeEnv === "development"
      ? { level: "info", redact: ["req.headers.authorization"] }
      : false
  });

  await app.register(cors, {
    origin: env.frontendUrl,
    methods: ["GET", "POST", "DELETE", "OPTIONS"]
  });

  await app.register(jwt, {
    secret: env.jwtSecret ?? ""
  });

  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number" &&
      error.statusCode >= 400
        ? error.statusCode
        : 500;
    request.log.error({ err: error, url: request.url }, "request failed");
    reply.status(statusCode).send({
      error: {
        code: statusCode === 401 ? "UNAUTHORIZED" : "INTERNAL_ERROR",
        message: statusCode === 401 ? "Authentication required" : "An unexpected error occurred"
      }
    });
  });

  await registerHealthRoutes(app);
  await registerAuthRoutes(app);
  await registerEvalRoutes(app);
  await registerMcpRoutes(app, env.jwtSecret);
  return app;
}
