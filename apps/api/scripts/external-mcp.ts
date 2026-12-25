// Independent HTTP client for the local production build. No Genie, MCP SDK or commerce imports.
import { z } from "zod";
import { decodeJwt } from "jose";

export function check(ok: unknown, name: string): asserts ok {
  if (!ok) throw new Error("Check failed: " + name);
}
const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65535)
  .parse(process.env.MCP_TEST_PORT ?? 4000);
const base = "http://127.0.0.1:" + port;
const toolsSchema = z.object({
  tools: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      annotations: z.object({
        readOnlyHint: z.boolean(),
        destructiveHint: z.boolean(),
        openWorldHint: z.boolean(),
        idempotentHint: z.boolean(),
      }),
      inputSchema: z
        .object({
          type: z.literal("object"),
          properties: z.record(z.unknown()),
        })
        .passthrough(),
      outputSchema: z.object({
        type: z.literal("object"),
        properties: z.record(z.unknown()),
      }),
    }),
  ),
});
export async function external(budget: number, allergens: string[] = []) {
  const response = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ city: "Hyderabad", diet: "veg", budget, allergens }),
    redirect: "error",
  });
  if (!response.ok) {
    console.error("Evaluation user creation failed", response.status);
    throw new Error("Evaluation endpoint failed");
  }
  const { token } = z
    .object({ token: z.string() })
    .parse(await response.json());
  const claims = decodeJwt(token);
  check(
    claims.sandbox &&
      claims.sub &&
      claims.exp &&
      claims.iat &&
      claims.exp - claims.iat === 86400,
    "fresh evaluation credentials",
  );
  let seq = 0;
  async function rpc(method: string, params: Record<string, unknown> = {}) {
    const notification = method === "notifications/initialized";
    const id = ++seq;
    const start = performance.now();
    const res = await fetch(base + "/mcp", {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        ...(id > 1 ? { "MCP-Protocol-Version": "2025-11-25" } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method,
        params,
        ...(notification ? {} : { id }),
      }),
    });
    if (notification) {
      check(res.status === 202, "notification acknowledgement");
      return;
    }
    const body = z
      .object({
        jsonrpc: z.literal("2.0"),
        id: z.literal(id),
        result: z.record(z.unknown()),
      })
      .parse(await res.json());
    console.log(
      "external",
      params.name ?? method,
      Math.round(performance.now() - start),
      "ms",
    );
    return body.result;
  }
  const hello = await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "twiggy-independent-http", version: "1.0" },
  });
  check(hello?.protocolVersion === "2025-11-25", "protocol negotiation");
  await rpc("notifications/initialized");
  const { tools } = toolsSchema.parse(await rpc("tools/list"));
  check(
    tools.length === 10 &&
      tools.every(
        (t) =>
          t.outputSchema.properties.success &&
          [
            "get_menu",
            "view_cart",
            "search_restaurants",
            "track_order",
          ].includes(t.name) === t.annotations.readOnlyHint,
      ),
    "tool contracts",
  );
  async function call(
    name: string,
    args: Record<string, unknown> = {},
    expected?: string,
  ) {
    const result = await rpc("tools/call", { name, arguments: args });
    check(
      result && !JSON.stringify(result).includes(token),
      "credential boundary",
    );
    if (expected === "invalid-input") {
      check(result.isError, "SDK rejection");
      return {} as Record<string, unknown>;
    }
    const data = z.record(z.unknown()).parse(result.structuredContent);
    const content = z
      .array(z.object({ type: z.literal("text"), text: z.string() }))
      .parse(result.content);
    check(
      content.length === 1 && content[0]?.text === JSON.stringify(data),
      "text and structure agree",
    );
    if (expected)
      check(
        result.isError &&
          data.success === false &&
          z.object({ code: z.string() }).parse(data.error).code === expected,
        expected,
      );
    else check(!result.isError && data.success === true, "success " + name);
    return data;
  }
  return { call, tools, userId: claims.sub };
}
export function report(error: unknown) {
  if (error instanceof z.ZodError)
    console.error(
      "validation",
      error.issues.map((i) => [i.path.join("."), i.code]),
    );
  console.error(
    error instanceof Error && error.message.startsWith("Check failed:")
      ? error.message
      : error instanceof Error
        ? error.name
        : "verification failed",
  );
  process.exitCode = 1;
}
