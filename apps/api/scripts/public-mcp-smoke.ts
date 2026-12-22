import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const baseUrl = (process.argv[2] ?? process.env.PUBLIC_API_URL ?? "").replace(/\/$/, "");
const readinessTimeoutMs = Number(process.env.PUBLIC_MCP_READINESS_TIMEOUT_MS ?? 60_000);
const maximumReadinessTimeoutMs = 5 * 60_000;

function validateReadinessTimeout(): void {
  if (!Number.isInteger(readinessTimeoutMs) || readinessTimeoutMs < 1 ||
      readinessTimeoutMs > maximumReadinessTimeoutMs) {
    throw new Error(`PUBLIC_MCP_READINESS_TIMEOUT_MS must be between 1 and ${maximumReadinessTimeoutMs}`);
  }
}

async function waitForHealth(url: string, timeoutMs: number): Promise<number> {
  const started = Date.now();
  const deadline = started + timeoutMs;
  while (Date.now() < deadline) {
    const remainingMs = deadline - Date.now();
    const requestTimeoutMs = Math.max(1, Math.min(1500, remainingMs));
    try {
      const response = await fetch(`${url}/api/health`, {
        signal: AbortSignal.timeout(requestTimeoutMs)
      });
      if (response.ok) return Date.now() - started;
    } catch {
      // Cold-start or network recovery may temporarily make health unavailable.
    }
    const delayMs = Math.min(1500, Math.max(0, deadline - Date.now()));
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new Error(`Health endpoint did not become available within ${timeoutMs} ms`);
}

async function main(): Promise<void> {
  if (!baseUrl) throw new Error("Supply a public API base URL as an argument or PUBLIC_API_URL");
  validateReadinessTimeout();
  const coldStartLatencyMs = await waitForHealth(baseUrl, readinessTimeoutMs);

  const healthStarted = Date.now();
  const healthResponse = await fetch(`${baseUrl}/api/health`);
  const healthLatencyMs = Date.now() - healthStarted;
  if (!healthResponse.ok) throw new Error(`Health check failed with HTTP ${healthResponse.status}`);

  const evalResponse = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 300
    })
  });
  if (!evalResponse.ok) throw new Error(`Evaluation token request failed with HTTP ${evalResponse.status}`);
  const { token } = await evalResponse.json() as { token: string };

  const unauthorizedResponse = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "public-smoke", version: "1.0.0" }
    } })
  });
  if (unauthorizedResponse.status !== 401) {
    throw new Error(`Unauthorized MCP request returned HTTP ${unauthorizedResponse.status}`);
  }

  const client = new Client({ name: "twiggy-public-smoke", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } }
  });
  let toolsDiscovered = 0;
  let eligibleRestaurantsFound = 0;
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    toolsDiscovered = tools.tools.length;
    const expected = [
      "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order",
      "place_order", "track_order", "cancel_order", "update_cart", "set_order_constraints"
    ];
    for (const name of expected) {
      if (!tools.tools.some((tool) => tool.name === name)) throw new Error(`Missing MCP tool: ${name}`);
    }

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
        limit: 10
      }
    });
    if (search.isError) throw new Error("Search tool failed");
    const searchContent = search.structuredContent as { items: Array<{ id: string }> } | undefined;
    if (!searchContent || searchContent.items.length === 0) {
      throw new Error("Search returned no eligible restaurants");
    }
    eligibleRestaurantsFound = searchContent.items.length;

    const menu = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: "R085", diet: "veg", max_price: 300, min_spice_level: 4, max_eta: 30 }
    });
    if (menu.isError) throw new Error("Menu tool failed");

    const add = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: "D2114", quantity: 1 }
    });
    if (add.isError) throw new Error("Add-to-cart tool failed");

    const cart = await client.callTool({ name: "view_cart", arguments: {} });
    if (cart.isError) throw new Error("View-cart tool failed");

    const ordersBefore = await fetch(`${baseUrl}/api/orders`, {
      headers: { authorization: `Bearer ${token}` }
    });
    if (!ordersBefore.ok) throw new Error(`Order-history precheck failed with HTTP ${ordersBefore.status}`);
    const beforeBody = await ordersBefore.json() as { total: number };
    if (beforeBody.total !== 0) throw new Error("Sandbox evaluation user unexpectedly had existing orders");

    const preview = await client.callTool({ name: "preview_order", arguments: {} });
    if (preview.isError) throw new Error("Preview tool failed");
    const previewContent = preview.structuredContent as {
      preview: { confirmation_id: string };
    } | undefined;
    if (!previewContent?.preview.confirmation_id) throw new Error("Preview returned no confirmation ID");

    const placed = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: previewContent.preview.confirmation_id }
    });
    if (placed.isError) throw new Error("Place-order tool failed");
    const placedContent = placed.structuredContent as { order: { id: string } } | undefined;
    if (!placedContent?.order.id) throw new Error("Place-order tool returned no order");

    const tracked = await client.callTool({
      name: "track_order",
      arguments: { order_id: placedContent.order.id }
    });
    if (tracked.isError) throw new Error("Track-order tool failed");
  } finally {
    await client.close();
  }

  console.log(JSON.stringify({
    healthHttpStatus: healthResponse.status,
    healthLatencyMs,
    coldStartLatencyMs,
    readinessTimeoutMs,
    unauthorizedMcpStatus: unauthorizedResponse.status,
    toolsDiscovered,
    eligibleRestaurantsFound,
    orderBeforePlacement: 0,
    orderPlaced: true,
    orderTracked: true
  }));
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Public MCP smoke test failed");
  process.exitCode = 1;
});
