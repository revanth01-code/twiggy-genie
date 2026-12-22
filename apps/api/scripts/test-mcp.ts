import dotenv from "dotenv";
import { resolve } from "node:path";
import { decodeJwt, SignJWT } from "jose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { buildApp } from "../src/app.js";
import { disconnectDatabase } from "../src/config/prisma.js";
import { prisma } from "../src/config/prisma.js";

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
  await prisma.$queryRaw`SELECT 1`;
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("Could not determine test server address");
  const url = `http://127.0.0.1:${address.port}/mcp`;

  const evalResponseA = await fetch(`http://127.0.0.1:${address.port}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "bengaluru", budget: 300 })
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
    const requiredTools = [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
      "update_cart",
      "set_order_constraints"
    ];
    for (const name of requiredTools) {
      if (!tools.tools.some((tool) => tool.name === name)) {
        throw new Error(`${name} was not discovered`);
      }
    }
    const ping = await client.callTool({
      name: "ping_twiggy",
      arguments: { message: "database-evaluation-user" }
    });
    const text = ping.structuredContent as
      | { success: boolean; message: string; userId: string }
      | undefined;
    const subject = decodeJwt(token).sub;
    if (!text || text.success !== true || text.userId !== subject) {
      throw new Error("Identity mismatch with database evaluation user");
    }
    if (subject === decodeJwt(tokenA).sub) {
      const search = await client.callTool({
        name: "search_restaurants",
        arguments: {
          city: "Bengaluru",
          diet: "veg",
          max_price: 300,
          min_spice_level: 4,
          max_eta: 30,
          excluded_allergens: ["peanut"],
          open_only: true,
          limit: 20
        }
      });
      if (search.isError) throw new Error("MCP search_restaurants failed");

      const menu = await client.callTool({
        name: "get_menu",
        arguments: { restaurant_id: "R085", max_price: 300, diet: "veg", min_spice_level: 4, max_eta: 30 }
      });
      if (menu.isError) throw new Error("MCP get_menu failed");

      const constraints = await client.callTool({
        name: "set_order_constraints",
        arguments: { diet: "veg", excluded_allergens: ["peanut"], max_total: 300, max_eta: 30 }
      });
      if (constraints.isError) throw new Error("MCP set_order_constraints failed");

      const add = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D2114", quantity: 1 }
      });
      if (add.isError) throw new Error("MCP add_to_cart failed");

      const unsafe = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0002", quantity: 1 }
      });
      if (!unsafe.isError) throw new Error("MCP allowed a vegetarian user's nonveg dish");

      const crossRestaurant = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 }
      });
      if (!crossRestaurant.isError) throw new Error("MCP allowed a cross-restaurant cart mutation");

      const overBudget = await client.callTool({
        name: "update_cart",
        arguments: { operation: "set_quantity", dish_id: "D2114", quantity: 2 }
      });
      if (!overBudget.isError) throw new Error("MCP allowed an over-budget cart quantity");

      const cart = await client.callTool({ name: "view_cart", arguments: {} });
      if (cart.isError) throw new Error("MCP view_cart failed");

      const preview = await client.callTool({ name: "preview_order", arguments: {} });
      if (preview.isError) throw new Error("MCP preview_order failed");
      const previewData = preview.structuredContent as
        | { success: boolean; preview: { confirmation_id: string; totalPaise: number } }
        | undefined;
      if (!previewData?.preview.confirmation_id) throw new Error("MCP preview returned no confirmation");

      const placed = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: previewData.preview.confirmation_id }
      });
      if (placed.isError) {
        throw new Error(`MCP place_order failed: ${JSON.stringify(placed.structuredContent)}`);
      }
      const placedData = placed.structuredContent as
        | { success: boolean; order: { id: string } }
        | undefined;
      if (!placedData?.order.id) throw new Error("MCP place_order returned no order");

      const replay = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: previewData.preview.confirmation_id }
      });
      if (replay.isError) throw new Error("MCP replayed confirmation failed idempotently");

      const tracked = await client.callTool({
        name: "track_order",
        arguments: { order_id: placedData.order.id }
      });
      if (tracked.isError) throw new Error("MCP track_order failed");

      const cancelled = await client.callTool({
        name: "cancel_order",
        arguments: { order_id: placedData.order.id, reason: "MCP integration test" }
      });
      if (cancelled.isError) throw new Error("MCP cancel_order failed");

      const update = await client.callTool({
        name: "update_cart",
        arguments: { operation: "clear" }
      });
      if (update.isError) throw new Error("MCP update_cart failed");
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
