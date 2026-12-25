import type { FastifyInstance } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "./server.js";
import { loadMcpUser } from "./context.js";

function getOperation(body: unknown): { method: string; toolName?: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { method: "unknown" };
  }
  const message = body as Record<string, unknown>;
  const params = typeof message.params === "object" && message.params !== null
    ? message.params as Record<string, unknown>
    : undefined;
  const rawMethod = typeof message.method === "string" ? message.method : "unknown";
  const rawToolName = typeof params?.name === "string" ? params.name : undefined;
  return {
    method: /^[a-zA-Z/.-]{1,80}$/.test(rawMethod) ? rawMethod : "unknown",
    ...(rawToolName && /^[a-zA-Z0-9_-]{1,64}$/.test(rawToolName) ? { toolName: rawToolName } : {})
  };
}

export async function registerMcpRoutes(app: FastifyInstance, jwtSecret: string | undefined): Promise<void> {
  app.post("/mcp", async (request, reply) => {
    const diagnosticsEnabled = process.env.MCP_DIAGNOSTICS === "true";
    const startedAt = performance.now();
    const operation = getOperation(request.body);
    const testOperationId = request.headers["x-mcp-test-operation-id"];
    const correlationId = typeof testOperationId === "string" &&
      /^[a-zA-Z0-9._-]{1,80}$/.test(testOperationId)
      ? testOperationId
      : undefined;
    const diagnosticFields = {
      requestId: request.id,
      ...(correlationId ? { clientOperationId: correlationId } : {}),
      method: operation.method,
      ...(operation.toolName ? { toolName: operation.toolName } : {})
    };
    const logTiming = (event: string, elapsedMs: number, extra: Record<string, unknown> = {}) => {
      if (diagnosticsEnabled) {
        request.log.info({ ...diagnosticFields, event, elapsedMs, ...extra }, "MCP request diagnostic");
      }
    };
    logTiming("started", 0);

    if (!jwtSecret) {
      logTiming("authentication_rejected", performance.now() - startedAt, { statusCode: 503 });
      return reply.status(503).send({
        error: { code: "MCP_AUTH_NOT_CONFIGURED", message: "MCP authentication is not configured" }
      });
    }

    const authenticationStartedAt = performance.now();
    try {
      await request.jwtVerify();
    } catch {
      logTiming("authentication_rejected", performance.now() - authenticationStartedAt, { statusCode: 401 });
      return reply.header("WWW-Authenticate", "Bearer").status(401).send({
        error: { code: "UNAUTHORIZED", message: "A valid bearer token is required" }
      });
    }
    logTiming("authentication_completed", performance.now() - authenticationStartedAt);

    const payload = request.user as { sub?: string };
    if (!payload.sub) {
      logTiming("authentication_rejected", performance.now() - startedAt, { statusCode: 401 });
      return reply.header("WWW-Authenticate", "Bearer").status(401).send({
        error: { code: "UNAUTHORIZED", message: "Bearer token is missing a subject" }
      });
    }

    const userLookupStartedAt = performance.now();
    let user;
    try {
      user = await loadMcpUser(payload.sub);
    } catch (error) {
      logTiming("database_identity_lookup_failed", performance.now() - userLookupStartedAt, {
        errorName: error instanceof Error ? error.name : "UnknownError"
      });
      throw error;
    }
    logTiming("database_identity_lookup_completed", performance.now() - userLookupStartedAt);

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });
    const server = createMcpServer(user);
    const connectStartedAt = performance.now();
    try {
      await server.connect(transport);
    } catch (error) {
      logTiming("server_transport_connect_failed", performance.now() - connectStartedAt, {
        errorName: error instanceof Error ? error.name : "UnknownError"
      });
      throw error;
    }
    logTiming("server_transport_connected", performance.now() - connectStartedAt);
    const transportStartedAt = performance.now();
    try {
      await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch (error) {
      logTiming(
        operation.method === "tools/call" ? "tool_execution_failed" : "transport_request_failed",
        performance.now() - transportStartedAt,
        { errorName: error instanceof Error ? error.name : "UnknownError" }
      );
      throw error;
    }
    logTiming(
      operation.method === "tools/call" ? "tool_execution_completed" : "transport_request_completed",
      performance.now() - transportStartedAt
    );
    logTiming("completed", performance.now() - startedAt, { statusCode: reply.statusCode });
    reply.hijack();
  });

  app.get("/mcp", async (_request, reply) => {
    return reply.header("Allow","POST, OPTIONS").status(405).send({
      error: { code: "METHOD_NOT_ALLOWED", message: "Stateless MCP transport uses POST" }
    });
  });

  app.delete("/mcp", async (_request, reply) => {
    return reply.header("Allow","POST, OPTIONS").status(405).send({
      error: { code: "METHOD_NOT_ALLOWED", message: "Stateless MCP transport does not issue sessions" }
    });
  });
}
