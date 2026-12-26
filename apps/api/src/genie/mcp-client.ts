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

  constructor(private readonly bearerToken: string, private readonly signal?: AbortSignal) {}

  async connect(): Promise<void> {
    const env = readEnvironment();
    const url = new URL(`http://127.0.0.1:${env.port}/mcp`);
    this.transport = new StreamableHTTPClientTransport(url, {
      requestInit: {
        headers: { authorization: `Bearer ${this.bearerToken}` }
      }
    });
    try {
      await this.client.connect(this.transport, {signal:this.signal});
    } catch (error) {
      await this.client.close().catch(()=>{});
      throw error;
    }
  }

  async listTools() {
    return this.client.listTools();
  }

  async callTool(name: string, arguments_: Record<string, unknown>): Promise<McpToolResult> {
    // An in-flight write must resolve so its receipt can still be persisted
    // after a browser disconnect. Only cancel read-only requests.
    const options = ["search_restaurants","get_menu","view_cart","track_order"].includes(name)
      ? { signal:this.signal } : undefined;
    return await this.client.callTool({ name, arguments: arguments_ }, undefined, options) as McpToolResult;
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}
