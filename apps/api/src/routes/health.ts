import type { FastifyInstance } from "fastify";
import { prisma } from "../config/prisma.js";

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/health", async () => ({
    status: "ok",
    service: "twiggy-commerce-api"
  }));

  app.get("/api/ready", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return reply.send({ status: "ready", service: "twiggy-commerce-api" });
    } catch {
      return reply.status(503).send({
        status: "unavailable",
        service: "twiggy-commerce-api",
        reason: "database_unavailable"
      });
    }
  });
}
