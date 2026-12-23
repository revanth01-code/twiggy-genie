import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readEnvironment } from "../config/env.js";

export interface McpToolResult {
  isError?: boolean;
  content: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

export class GenieMcpClient {
  readonly client = new Client({ name: "twiggy-genie-agent", version: "0.1.0" });
  private transport: StreamableHTTPClientTransport | null = null;

  constructor(private readonly bearerToken: string) {}

  async connect(): Promise<void> {
    const env = readEnvironment();
    const url = new URL(`http://127.0.0.1:${env.port}/mcp`);
    this.transport = new StreamableHTTPClientTransport(url, {
      requestInit: {
        headers: { authorization: `Bearer ${this.bearerToken}` }
      }
    });
    await this.client.connect(this.transport);
  }

  async listTools() {
    return this.client.listTools();
  }

  async callTool(name: string, arguments_: Record<string, unknown>): Promise<McpToolResult> {
    return await this.client.callTool({ name, arguments: arguments_ }) as McpToolResult;
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}
