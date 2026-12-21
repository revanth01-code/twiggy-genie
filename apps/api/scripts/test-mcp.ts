import dotenv from "dotenv";
import { resolve } from "node:path";
import { decodeJwt, SignJWT } from "jose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { buildApp } from "../src/app.js";
import { disconnectDatabase } from "../src/config/prisma.js";

async function createToken(secret: string, subject: string, expiresInSeconds = 300): Promise<string> {
  return new SignJWT({ role: "synthetic-test" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(new TextEncoder().encode(secret));
}

async function main(): Promise<void> {
  dotenv.config({ path: resolve(process.cwd(), "../../.env") });
  dotenv.config({ path: resolve(process.cwd(), ".env") });
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required");
  process.env.JWT_SECRET = secret;
  process.env.NODE_ENV = "test";
  const app = await buildApp();
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("Could not determine test server address");
  const url = `http://127.0.0.1:${address.port}/mcp`;

  const evalResponseA = await fetch(`http://127.0.0.1:${address.port}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanuts"], city: "bengaluru", budget: 500 })
  });
  if (!evalResponseA.ok) throw new Error("Evaluation token A could not be created");
  const tokenA = (await evalResponseA.json() as { token: string }).token;

  const evalResponseB = await fetch(`http://127.0.0.1:${address.port}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diet: "jain", allergens: ["milk"], city: "Pune", budget: 750 })
  });
  if (!evalResponseB.ok) throw new Error("Evaluation token B could not be created");
  const tokenB = (await evalResponseB.json() as { token: string }).token;
  const expiredToken = await createToken(secret, "synthetic-expired-user", -60);
  const nonexistentToken = await createToken(secret, "00000000-0000-0000-0000-000000000000");

  async function directStatus(token?: string): Promise<number> {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "phase-one-direct-test", version: "1.0.0" }
        }
      })
    });
    return response.status;
  }

  if (await directStatus() !== 401) throw new Error("Missing bearer token was not rejected");
  if (await directStatus("not-a-valid-jwt") !== 401) throw new Error("Invalid bearer token was not rejected");
  if (await directStatus(expiredToken) !== 401) throw new Error("Expired bearer token was not rejected");
  if (await directStatus(nonexistentToken) !== 401) throw new Error("Unknown database user was not rejected");

  async function exerciseUser(token: string): Promise<void> {
    const client = new Client({ name: "phase-one-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { authorization: `Bearer ${token}` } }
    });
    await client.connect(transport);
    const tools = await client.listTools();
    if (!tools.tools.some((tool) => tool.name === "ping_twiggy")) {
      throw new Error("ping_twiggy was not discovered");
    }
    const result = await client.callTool({
      name: "ping_twiggy",
      arguments: { message: "database-evaluation-user" }
    });
    const text = result.structuredContent as
      | { success: boolean; message: string; userId: string }
      | undefined;
    const subject = decodeJwt(token).sub;
    if (!text || text.success !== true || text.userId !== subject) {
      throw new Error("Identity mismatch with database evaluation user");
    }
    await client.close();
  }

  await exerciseUser(tokenA);
  await exerciseUser(tokenB);
  await Promise.all([
    exerciseUser(tokenA),
    exerciseUser(tokenB)
  ]);

  await app.close();
  await disconnectDatabase();
  console.log("MCP spike verified: discovery, ping, auth rejection, isolation and concurrent calls");
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
