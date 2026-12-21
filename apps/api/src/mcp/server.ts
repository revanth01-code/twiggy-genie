import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function createMcpServer(syntheticUserId: string): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "0.1.0"
  });

  server.tool(
    "ping_twiggy",
    "Verify MCP connectivity and bearer authentication",
    {
      message: z.string().optional()
    },
    async ({ message }) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            success: true,
            message: message ?? "pong",
            userId: syntheticUserId
          })
        }
      ],
      structuredContent: {
        success: true,
        message: message ?? "pong",
        userId: syntheticUserId
      }
    })
  );

  return server;
}
