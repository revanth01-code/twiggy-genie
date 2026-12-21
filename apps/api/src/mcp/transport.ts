import type { FastifyInstance } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "./server.js";
import { prisma } from "../config/prisma.js";

export async function registerMcpRoutes(app: FastifyInstance, jwtSecret: string | undefined): Promise<void> {
  app.post("/mcp", async (request, reply) => {
    if (!jwtSecret) {
      return reply.status(503).send({
        error: { code: "MCP_AUTH_NOT_CONFIGURED", message: "MCP authentication is not configured" }
      });
    }

    try {
      await request.jwtVerify();
    } catch {
      return reply.status(401).send({
        error: { code: "UNAUTHORIZED", message: "A valid bearer token is required" }
      });
    }

    const payload = request.user as { sub?: string };
    if (!payload.sub) {
      return reply.status(401).send({
        error: { code: "UNAUTHORIZED", message: "Bearer token is missing a subject" }
      });
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) {
      return reply.status(401).send({
        error: { code: "UNKNOWN_USER", message: "The bearer token references no database user" }
      });
    }

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });
    const server = createMcpServer(user.id);
    await server.connect(transport);
    await transport.handleRequest(request.raw, reply.raw, request.body);
    reply.hijack();
  });

  app.get("/mcp", async (_request, reply) => {
    return reply.status(405).send({
      error: { code: "METHOD_NOT_ALLOWED", message: "Stateless MCP transport uses POST" }
    });
  });

  app.delete("/mcp", async (_request, reply) => {
    return reply.status(405).send({
      error: { code: "METHOD_NOT_ALLOWED", message: "Stateless MCP transport does not issue sessions" }
    });
  });
}
