import { pastMeals } from "../src/orders/history.js";
import { z } from "zod";
import dotenv from "dotenv";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { decodeJwt, SignJWT } from "jose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { disconnectDatabase } from "../src/config/prisma.js";
import { prisma } from "../src/config/prisma.js";
import { OrderSimulator, setActiveOrderSimulator } from "../src/simulator/order-simulator.js";

// Only static assertion labels are safe to report. SDK errors may include private request data.
class McpAssertion extends Error {}

function getErrorDetails(error: unknown): { errorName: string; errorCode?: string | number; assertion?: string } {
  if (error instanceof McpAssertion) return { errorName: "McpAssertion", assertion: error.message };
  const errorName = error instanceof Error ? error.name : "UnknownError";
  if (typeof error === "object" && error !== null && "code" in error &&
      (typeof error.code === "string" || typeof error.code === "number")) {
    return { errorName, errorCode: error.code };
  }
  return { errorName };
}

async function measure<T>(operation: string, action: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  console.info(JSON.stringify({
    scope: "test-mcp",
    event: "started",
    operation,
    at: new Date().toISOString()
  }));
  try {
    const result = await action();
    console.info(JSON.stringify({
      scope: "test-mcp",
      event: "completed",
      operation,
      elapsedMs: Math.round(performance.now() - startedAt),
      at: new Date().toISOString()
    }));
    return result;
  } catch (error) {
    console.error(JSON.stringify({
      scope: "test-mcp",
      event: "failed",
      operation,
      elapsedMs: Math.round(performance.now() - startedAt),
      at: new Date().toISOString(),
      ...getErrorDetails(error)
    }));
    throw error;
  }
}

function getRpcOperation(body: BodyInit | null | undefined): { method: string; toolName?: string } {
  if (typeof body !== "string") return { method: "unknown" };
  try {
    const message = JSON.parse(body) as Record<string, unknown>;
    const params = typeof message.params === "object" && message.params !== null
      ? message.params as Record<string, unknown>
      : undefined;
    return {
      method: typeof message.method === "string" ? message.method : "unknown",
      ...(typeof params?.name === "string" ? { toolName: params.name } : {})
    };
  } catch {
    return { method: "unknown" };
  }
}

function createTransport(url: string, token: string): StreamableHTTPClientTransport {
  return new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { authorization: `Bearer ${token}`, connection: "close" } },
    fetch: async (input, init) => {
      const operationId = randomUUID();
      const headers = new Headers(init?.headers);
      headers.set("x-mcp-test-operation-id", operationId);
      const operation = getRpcOperation(init?.body);
      const label = operation.method === "tools/call"
        ? `MCP wire tool ${operation.toolName ?? "unknown"}`
        : `MCP wire ${operation.method}`;
      const startedAt = performance.now();
      console.info(JSON.stringify({
        scope: "test-mcp-wire",
        event: "started",
        operationId,
        operation: label,
        at: new Date().toISOString()
      }));
      try {
        const response = await globalThis.fetch(input, { ...init, headers });
        console.info(JSON.stringify({
          scope: "test-mcp-wire",
          event: "completed",
          operationId,
          operation: label,
          statusCode: response.status,
          elapsedMs: Math.round(performance.now() - startedAt),
          at: new Date().toISOString()
        }));
        return response;
      } catch (error) {
        console.error(JSON.stringify({
          scope: "test-mcp-wire",
          event: "failed",
          operationId,
          operation: label,
          elapsedMs: Math.round(performance.now() - startedAt),
          at: new Date().toISOString(),
          ...getErrorDetails(error)
        }));
        throw error;
      }
    }
  });
}

const categorySchema = z.object({error:z.object({code:z.string().regex(/^[A-Z_]{1,64}$/)})});
const cartState = z.object({cart:z.object({version:z.number(),totalPaise:z.number(),items:z.array(z.object({dishId:z.string(),quantity:z.number()})),constraints:z.object({minSpiceLevel:z.number().nullable().optional()})})});
async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
  category = "MCP tool invocation"
) {
  const result = await measure(`${category}: ${name}`, () => client.callTool({ name, arguments: args }));
  const categoryResult = categorySchema.safeParse(result.structuredContent);
  console.info(JSON.stringify({
    scope: "test-mcp",
    event: "tool_result",
    errorCode: categoryResult.success ? categoryResult.data.error.code : undefined,
    operation: name,
    isError: result.isError === true,
    at: new Date().toISOString()
  }));
  return result;
}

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
  process.env.MCP_DIAGNOSTICS = "true";
  let app: FastifyInstance | undefined;
  let simulator: OrderSimulator | undefined;
  let testFailure: unknown;
  let shutdownFailure: unknown;
  let simulatorWakeCompletions = 0;
  const simulatorEvents: string[] = [];

  try {
    await measure("Database readiness", () => prisma.$queryRaw`SELECT 1`);
    app = await measure("Test application startup", buildApp);
    await measure("HTTP listener startup", () => app!.listen({ host: "127.0.0.1", port: 0 }));
    process.env.ENABLE_ORDER_SIMULATOR = "true";
    simulator = new OrderSimulator(undefined, (diagnostic) => {
      simulatorEvents.push(diagnostic.event);
      if (diagnostic.event === "wake_completed") simulatorWakeCompletions += 1;
      console.info(JSON.stringify({
        scope: "test-mcp-simulator",
        ...diagnostic,
        at: new Date().toISOString()
      }));
    });
    setActiveOrderSimulator(simulator);
    await measure("Order simulator startup and recovery", () => simulator!.start());
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("Could not determine test server address");
    const url = `http://127.0.0.1:${address.port}/mcp`;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const evalResponseA = await measure("Create evaluation test user A", () => fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "bengaluru", budget: 300 })
    }));
    if (!evalResponseA.ok) throw new Error("Evaluation token A could not be created");
    const tokenA = (await evalResponseA.json() as { token: string }).token;

    const evalResponseB = await measure("Create evaluation test user B", () => fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ diet: "jain", allergens: ["milk"], city: "Pune", budget: 750 })
    }));
    if (!evalResponseB.ok) throw new Error("Evaluation token B could not be created");
    const tokenB = (await evalResponseB.json() as { token: string }).token;

    const evalResponseC = await measure("Create evaluation test user C", () => fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ diet: "eggetarian", allergens: [], city: "Pune", budget: 750 })
    }));
    if (!evalResponseC.ok) throw new Error("Evaluation token C could not be created");
    const tokenC = (await evalResponseC.json() as { token: string }).token;
    const evalResponseD = await measure("Create evaluation test user D", () => fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 })
    }));
    if (!evalResponseD.ok) throw new Error("Evaluation token D could not be created");
    const tokenD = (await evalResponseD.json() as { token: string }).token;
    const expiredToken = await createToken(secret, "synthetic-expired-user", -60);
    const nonexistentToken = await createToken(secret, "00000000-0000-0000-0000-000000000000");

    async function directStatus(label: string, token?: string): Promise<number> {
      const status = await measure(`Authentication rejection test: ${label}`, async () => {
        const operationId = randomUUID();
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "x-mcp-test-operation-id": operationId,
            connection: "close",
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
      });
      console.info(JSON.stringify({
        scope: "test-mcp",
        event: "authentication_rejection_result",
        operation: label,
        statusCode: status,
        at: new Date().toISOString()
      }));
      return status;
    }

    if (await directStatus("missing bearer token") !== 401) throw new Error("Missing bearer token was not rejected");
    if (await directStatus("invalid bearer token", "not-a-valid-jwt") !== 401) {
      throw new Error("Invalid bearer token was not rejected");
    }
    if (await directStatus("expired bearer token", expiredToken) !== 401) {
      throw new Error("Expired bearer token was not rejected");
    }
    if (await directStatus("unknown database user", nonexistentToken) !== 401) {
      throw new Error("Unknown database user was not rejected");
    }

    let ownedOrderId: string | undefined;
    async function exerciseUser(token: string): Promise<void> {
      const client = new Client({ name: "phase-one-test", version: "1.0.0" });
      const transport = createTransport(url, token);
      const subject = decodeJwt(token).sub;
      try {
        await measure("MCP client connection and initialize handshake", () => client.connect(transport));
        const tools = await measure("MCP tool discovery", () => client.listTools());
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
          "set_order_constraints",
          "get_my_preferences",
          "update_my_preferences",
          "reset_my_preferences"
        ];
        for (const name of requiredTools) {
          if (!tools.tools.some((tool) => tool.name === name)) {
            throw new Error(`${name} was not discovered`);
          }
        }
        const ping = await callTool(client, "ping_twiggy", { message: "database-evaluation-user" });
        const pingData = ping.structuredContent as
          | { success: boolean; message: string; userId: string }
          | undefined;
        if (!pingData || pingData.success !== true || pingData.userId !== subject) {
          throw new Error("Identity mismatch with database evaluation user");
        }

        if (subject === decodeJwt(tokenA).sub) {
          const search = await callTool(client, "search_restaurants", {
            city: "Bengaluru",
            diet: "veg",
            max_price: 300,
            min_spice_level: 4,
            max_eta: 30,
            excluded_allergens: ["peanut"],
            open_only: true,
            limit: 20
          });
          if (search.isError) throw new McpAssertion("MCP search_restaurants failed");

          const menu = await callTool(client, "get_menu", {
            restaurant_id: "R085",
            max_price: 300,
            diet: "veg",
            min_spice_level: 4,
            max_eta: 30
          });
          if (menu.isError) throw new McpAssertion("MCP get_menu failed");

          const constraints = await callTool(client, "set_order_constraints", {
            diet: "veg",
            excluded_allergens: ["peanut"],
            max_total: 300,
            min_spice_level: 3,
            max_eta: 30
          }, "Cart mutation");
          if (constraints.isError) throw new McpAssertion("MCP set_order_constraints failed");

          const add = await callTool(client, "add_to_cart", { dish_id: "D2114", quantity: 1 }, "Cart mutation");
          if (add.isError) throw new McpAssertion("MCP add_to_cart failed");

          const beforeSwap = cartState.parse((await callTool(client,"view_cart",{})).structuredContent).cart;
          if (beforeSwap.constraints.minSpiceLevel !== 3 || beforeSwap.items[0]?.dishId !== "D2114")
            throw new McpAssertion("Incorrect swap preconditions");
          const mild = await callTool(client, "update_cart", {
            operation: "swap", old_dish_id: "D2114", new_dish_id: "D2101"
          }, "Cart guardrail");
          if (!mild.isError || categorySchema.parse(mild.structuredContent).error.code !== "CART_CONSTRAINT_CONFLICT")
            throw new McpAssertion("MCP swap must enforce the minimum spice level");
          const unsafe = await callTool(client, "add_to_cart", { dish_id: "D0002", quantity: 1 }, "Cart guardrail");
          if (!unsafe.isError) throw new McpAssertion("MCP allowed a vegetarian user's nonveg dish");

          const peanutDish = await measure("Find allergen guardrail fixture", () => prisma.dish.findFirst({
            where: {
              allergens: { has: "peanut" },
              restaurant: { isOpen: true, city: "Bengaluru" }
            }
          }));
          if (peanutDish) {
            const allergenResult = await callTool(
              client,
              "add_to_cart",
              { dish_id: peanutDish.id, quantity: 1 },
              "Cart guardrail"
            );
            if (!allergenResult.isError) throw new McpAssertion("MCP allowed a peanut-allergic user to add peanut dish");
          }

          const closedDish = await measure("Find closed-restaurant guardrail fixture", () =>
            prisma.dish.findFirst({ where: { restaurant: { isOpen: false } } })
          );
          if (closedDish) {
            const closedResult = await callTool(
              client,
              "add_to_cart",
              { dish_id: closedDish.id, quantity: 1 },
              "Cart guardrail"
            );
            if (!closedResult.isError) throw new McpAssertion("MCP allowed an item from a closed restaurant");
          }

          const crossRestaurant = await callTool(
            client,
            "add_to_cart",
            { dish_id: "D0001", quantity: 1 },
            "Cart guardrail"
          );
          if (!crossRestaurant.isError) throw new McpAssertion("MCP allowed a cross-restaurant cart mutation");

          const overBudget = await callTool(
            client,
            "update_cart",
            { operation: "set_quantity", dish_id: "D2114", quantity: 2 },
            "Cart guardrail"
          );
          if (!overBudget.isError) throw new McpAssertion("MCP allowed an over-budget cart quantity");

          const cart = await callTool(client, "view_cart", {});
          if (cart.isError) throw new McpAssertion("MCP view_cart failed");

          if (JSON.stringify(cartState.parse(cart.structuredContent).cart) !== JSON.stringify(beforeSwap))
            throw new McpAssertion("Rejected mutation changed cart, limits or version");
          if (!subject) throw new McpAssertion("Missing sandbox identity");
          const expiring = await callTool(client,"preview_order",{});
          const expiredId = z.object({preview:z.object({confirmation_id:z.string().min(32)})}).parse(expiring.structuredContent).preview.confirmation_id;
          const aged = await prisma.orderConfirmation.updateMany({
            where:{userId:subject,user:{isSandbox:true},consumedAt:null,invalidatedAt:null},
            data:{expiry:new Date(Date.now()-1000)}
          });
          if(aged.count!==1)throw new McpAssertion("Expiry fixture was not isolated");
          const expired = await callTool(client,"place_order",{confirmation_id:expiredId});
          if(!expired.isError || categorySchema.parse(expired.structuredContent).error.code!=="CONFIRMATION_EXPIRED")
            throw new McpAssertion("Expired confirmation accepted or wrong error");
          const preview = await callTool(client, "preview_order", {}, "Confirmation operation");
          if (preview.isError) throw new McpAssertion("MCP preview_order failed");
          const previewData = preview.structuredContent as
            | { success: boolean; preview: { confirmation_id: string; totalPaise: number } }
            | undefined;
          if (!previewData?.preview.confirmation_id) throw new McpAssertion("MCP preview returned no confirmation");

          const wakeCountBeforePlacement = simulatorWakeCompletions;
          const placed = await callTool(
            client,
            "place_order",
            { confirmation_id: previewData.preview.confirmation_id },
            "Order operation"
          );
          if (placed.isError) throw new McpAssertion("MCP place_order failed");
          if (simulatorWakeCompletions !== wakeCountBeforePlacement + 1) {
            throw new McpAssertion("MCP place_order did not wake the order simulator");
          }
          const placedData = placed.structuredContent as
            | { success: boolean; order: { id: string } }
            | undefined;
          if (!placedData?.order.id) throw new McpAssertion("MCP place_order returned no order");
          ownedOrderId = placedData.order.id;

          const replay = await callTool(
            client,
            "place_order",
            { confirmation_id: previewData.preview.confirmation_id },
            "Confirmation replay guardrail"
          );
          if (replay.isError) throw new McpAssertion("MCP replayed confirmation failed idempotently");

          const tracked = await callTool(client, "track_order", { order_id: placedData.order.id }, "Simulator-dependent order operation");
          if (tracked.isError) throw new McpAssertion("MCP track_order failed");

          const cancelled = await callTool(
            client,
            "cancel_order",
            { order_id: placedData.order.id, reason: "MCP integration test" },
            "Simulator-dependent order operation"
          );
          if (cancelled.isError) throw new McpAssertion("MCP cancel_order failed");

          if (!subject) throw new McpAssertion("Missing owner identity");
          const history = await pastMeals({ id: subject }, { status: "ALL" });
          if (history.length !== 1 || history[0]?.order_id !== ownedOrderId || history[0].status !== "CANCELLED")
            throw new McpAssertion("Confirmation replay or cancellation changed the expected history");
          if ((await pastMeals({ id: subject }, {})).length)
            throw new McpAssertion("Cancelled order became a reorder candidate");
          const update = await callTool(client, "update_cart", { operation: "clear" }, "Cart mutation");
          if (update.isError) throw new McpAssertion("MCP update_cart failed");
        } else if (subject === decodeJwt(tokenB).sub) {
          const nonJain = await measure("Find Jain guardrail fixture", () => prisma.dish.findFirst({
            where: { jainFriendly: false, restaurant: { city: "Pune", isOpen: true } }
          }));
          if (nonJain) {
            const result = await callTool(
              client,
              "add_to_cart",
              { dish_id: nonJain.id, quantity: 1 },
              "Cart guardrail"
            );
            if (!result.isError) throw new McpAssertion("MCP allowed a Jain user to add a non-Jain dish");
          }
          if (ownedOrderId) {
            if (!subject || (await pastMeals({ id: subject }, { status: "ALL", order_id: ownedOrderId })).length)
              throw new McpAssertion("History exposed a different owner's order");
            const foreignTrack = await callTool(
              client,
              "track_order",
              { order_id: ownedOrderId },
              "Order ownership guardrail"
            );
            if (!foreignTrack.isError) throw new McpAssertion("MCP exposed another user's order through track_order");
            const foreignCancel = await callTool(
              client,
              "cancel_order",
              { order_id: ownedOrderId, reason: "unauthorized" },
              "Order ownership guardrail"
            );
            if (!foreignCancel.isError) throw new McpAssertion("MCP allowed another user to cancel an order");
          }
        } else if (subject === decodeJwt(tokenC).sub) {
          const nonveg = await measure("Find eggetarian guardrail fixture", () => prisma.dish.findFirst({
            where: { vegType: "nonveg", restaurant: { city: "Pune", isOpen: true } }
          }));
          if (nonveg) {
            const result = await callTool(
              client,
              "add_to_cart",
              { dish_id: nonveg.id, quantity: 1 },
              "Cart guardrail"
            );
            if (!result.isError) throw new McpAssertion("MCP allowed an eggetarian user to add a nonveg dish");
          }
        } else if (subject === decodeJwt(tokenD).sub) {
          const highValueAdd = await callTool(
            client,
            "add_to_cart",
            { dish_id: "D0621", quantity: 5 },
            "High-value cart mutation"
          );
          if (highValueAdd.isError) throw new McpAssertion("MCP high-value add_to_cart failed");

          const highCart = cartState.parse((await callTool(client,"view_cart",{})).structuredContent).cart;
          if (highCart.totalPaise <= 200000 || highCart.items[0]?.quantity!==5)
            throw new McpAssertion("Incorrect high-value preconditions");
          const firstPreview = await callTool(client, "preview_order", {}, "High-value confirmation");
          if (firstPreview.isError) throw new McpAssertion("MCP high-value preview failed");
          const firstPreviewData = firstPreview.structuredContent as
            | { preview: { confirmation_id: string; requires_additional_confirmation: boolean } }
            | undefined;
          if (!firstPreviewData?.preview.confirmation_id ||
              firstPreviewData.preview.requires_additional_confirmation !== true) {
            throw new McpAssertion("MCP high-value preview did not require a second confirmation");
          }

          const firstPlacement = await callTool(
            client,
            "place_order",
            { confirmation_id: firstPreviewData.preview.confirmation_id },
            "High-value confirmation challenge"
          );
          const firstPlacementData = firstPlacement.structuredContent as
            | { highValue?: { high_value_confirmation_required: boolean; orderCreated: boolean } }
            | undefined;
          if (firstPlacement.isError ||
              firstPlacementData?.highValue?.high_value_confirmation_required !== true ||
              firstPlacementData.highValue.orderCreated !== false) {
            throw new McpAssertion("MCP high-value challenge placed an order or failed to request confirmation");
          }

          const finalPreview = await callTool(client, "preview_order", {
            high_value_challenge_id: firstPreviewData.preview.confirmation_id
          }, "High-value final confirmation");
          if (finalPreview.isError) throw new McpAssertion("MCP high-value final preview failed");
          const finalPreviewData = finalPreview.structuredContent as
            | { preview: { confirmation_id: string } }
            | undefined;
          if (!finalPreviewData?.preview.confirmation_id) {
            throw new McpAssertion("MCP high-value final preview returned no confirmation");
          }

          const finalPlacement = await callTool(
            client,
            "place_order",
            { confirmation_id: finalPreviewData.preview.confirmation_id },
            "High-value final order"
          );
          if (finalPlacement.isError) throw new McpAssertion("MCP high-value final placement failed");
          const finalPlacementData = finalPlacement.structuredContent as
            | { order: { id: string } }
            | undefined;
          if (!finalPlacementData?.order.id) throw new McpAssertion("MCP high-value final placement returned no order");
          const tracked = await callTool(
            client,
            "track_order",
            { order_id: finalPlacementData.order.id },
            "High-value order tracking"
          );
          if (tracked.isError) throw new McpAssertion("MCP high-value order could not be tracked");
        }
      } finally {
        await measure("MCP client shutdown", () => client.close());
      }
    }

    await exerciseUser(tokenA);
    await exerciseUser(tokenB);
    await exerciseUser(tokenC);
    await exerciseUser(tokenD);
    await measure("Concurrent isolated authenticated MCP client workflows", () => Promise.all([
      exerciseUser(tokenB),
      exerciseUser(tokenC)
    ]).then(() => undefined));
  } catch (error) {
    testFailure = error;
  } finally {
    setActiveOrderSimulator(null);
    if (simulator) {
      try {
        await measure("Order simulator shutdown", () => simulator!.stop());
      } catch (error) {
        shutdownFailure = error;
      }
    }
    if (app) {
      try {
        await measure("Test application shutdown", () => app!.close());
      } catch (error) {
        shutdownFailure ??= error;
      }
    }
    try {
      await measure("Database connection pool shutdown", disconnectDatabase);
    } catch (error) {
      shutdownFailure ??= error;
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
    const activeResources = process.getActiveResourcesInfo();
    const httpServerListening = app?.server.listening ?? false;
    if (httpServerListening || activeResources.includes("Timeout")) {
      shutdownFailure ??= new Error("Test shutdown left an HTTP listener or timeout active");
    }
    console.info(JSON.stringify({
      scope: "test-mcp",
      event: "active_resources_after_shutdown",
      resources: activeResources,
      httpServerListening,
      activeTimeouts: activeResources.filter((resource) => resource === "Timeout").length,
      at: new Date().toISOString()
    }));
  }

  if (testFailure) throw testFailure;
  if (shutdownFailure) throw shutdownFailure;
  console.log("MCP integration verified: discovery, authentication rejection, guardrails, commerce, isolation, and concurrent calls");
}

void main().catch((error) => {
  console.error(JSON.stringify({ scope: "test-mcp", event: "failed", ...getErrorDetails(error) }));
  process.exitCode = 1;
});
