import { z } from "zod";
import type { Turn } from "./driver.js";
export const rates = { input: 0.3, output: 2.5 };
export const rowSchema = z.object({
  id: z.union([z.number(), z.string()]),
  success: z.boolean(),
  failure: z.string(),
  violations: z.array(z.string()),
  unresolved: z.array(z.string()),
  matched: z.number(),
  offTopic: z.number(),
  orders: z.number(),
  approvals: z.number(),
  ms: z.number().nonnegative(),
  turns: z.number().nonnegative(),
  mcp: z.number().nonnegative(),
  calls: z.number().nonnegative(),
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  unknown: z.number().nonnegative(),
  reserved: z.number().nonnegative(),
  usd: z.number().nonnegative(),
  evidence: z.array(z.string()),
});
export type Row = z.infer<typeof rowSchema>;
export function start(id: Row["id"]): Row {
  return {
    id,
    success: false,
    failure: "interrupted",
    violations: [],
    unresolved: [],
    matched: 0,
    offTopic: 0,
    orders: 0,
    approvals: 0,
    ms: 0,
    turns: 0,
    mcp: 0,
    calls: 0,
    input: 0,
    output: 0,
    usd: 0,
    reserved: 0,
    unknown: 0,
    evidence: [],
  };
}
export function aggregate(rows: Row[], planned: number) {
  const sum = (
    key:
      | "input"
      | "output"
      | "mcp"
      | "calls"
      | "ms"
      | "turns"
      | "orders"
      | "usd"
      | "reserved"
      | "unknown",
  ) => rows.reduce((s, r) => s + r[key], 0);
  const successes = rows.filter((r) => r.success).length;
  return {
    planned,
    started: rows.length,
    pending: planned - rows.length,
    successes,
    successRate: successes / planned,
    constraintViolations: rows.reduce((s, r) => s + r.violations.length, 0),
    affectedTasks: rows.filter((r) => r.violations.length).length,
    avgMcpPerStarted: sum("mcp") / (rows.length || 1),
    avgLatencyMsPerStarted: sum("ms") / (rows.length || 1),
    estimatedUSD: sum("usd"),
    reservedUnknownUSD: sum("reserved"),
    unknownUsageCalls: sum("unknown"),
    providerCalls: sum("calls"),
    input: sum("input"),
    output: sum("output"),
    turns: sum("turns"),
    orders: sum("orders"),
  };
}
export function observe(row: Row, t: Turn) {
  row.mcp += t.calls.length;
  row.evidence.push(
    [
      t.calls.join(","),
      t.cards?.items.map((x) => x.id).join(","),
      t.action?.name,
      t.preview ? (t.challenge ? "second-preview" : "preview") : "",
      t.error,
      t.status,
      "cart=" +
        t.state.cart.items.map((x) => x.dishId + "x" + x.quantity).join(",") +
        "@" +
        t.state.cart.totalPaise,
      "orders=" + t.state.orders.total,
    ]
      .filter(Boolean)
      .join(" "),
  );
}
export function report(rows: Row[], planned: number, suite: string) {
  const m = aggregate(rows, planned);
  return [
    "# Genie evaluation · " + suite,
    "",
    m.successes +
      "/" +
      planned +
      " successful (" +
      (m.successRate * 100).toFixed(1) +
      "%). " +
      m.pending +
      " pending. " +
      m.constraintViolations +
      " distinct task and constraint pairs across " +
      m.affectedTasks +
      " tasks.",
    "",
    "Mean per started task including failures — " +
      m.avgMcpPerStarted.toFixed(2) +
      " MCP calls, " +
      (m.avgLatencyMsPerStarted / 1000).toFixed(2) +
      " s. " +
      m.turns +
      " turns, " +
      m.providerCalls +
      " Gemini requests. " +
      m.input +
      " input and " +
      m.output +
      " output tokens. Estimated USD " +
      m.estimatedUSD.toFixed(6) +
      " plus " +
      m.unknownUsageCalls +
      " calls without usage (USD " +
      m.reservedUnknownUSD.toFixed(6) +
      " reserved).",
    "",
    "| ID | Result | Turns | MCP | Provider | ms | Tokens | USD | Orders | Issues |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|---|",
    ...rows.map(
      (r) =>
        "| " +
        [
          r.id,
          r.success ? "pass" : r.failure,
          r.turns,
          r.mcp,
          r.calls,
          r.ms,
          r.input + r.output,
          r.usd.toFixed(6),
          r.orders,
          [...r.violations, ...r.unresolved].join(", "),
        ].join(" | ") +
        " |",
    ),
    "",
  ].join("\n");
}

// Charge every outbound attempt before dispatch. Retain the reservation if
// the connection or process dies before final usage arrives.
export function meter(
  row: Row,
  limits: { calls: number; usd: number },
  rows: Row[],
  save: () => void,
  send: typeof fetch,
): typeof fetch {
  return async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "127.0.0.1") return send(input, options);
    if (
      url.hostname !== "generativelanguage.googleapis.com" ||
      !url.pathname.endsWith("/gemini-3.5-flash-lite:generateContent") ||
      typeof options?.body !== "string"
    )
      throw Error("unexpected transport");
    const config = z
      .object({
        generationConfig: z.object({
          maxOutputTokens: z.number().int().positive(),
        }),
      })
      .parse(JSON.parse(options.body));
    const reserve =
      ((Buffer.byteLength(options.body) + 2048) * rates.input +
        config.generationConfig.maxOutputTokens * rates.output) /
      1e6;
    const used = aggregate(rows, rows.length);
    if (
      used.providerCalls >= limits.calls ||
      used.estimatedUSD + used.reservedUnknownUSD + reserve > limits.usd
    ) {
      row.failure = "cap";
      save();
      return new Response(null, { status: 400 });
    }
    row.calls++;
    row.unknown++;
    row.reserved += reserve;
    save();
    const res = await send(input, { ...options, redirect: "error" }).catch(
      (error: unknown) => {
        row.evidence.push("provider-transport-failure");
        save();
        throw error;
      },
    );
    if (!res.ok) row.evidence.push("provider-http-" + res.status);
    if (res.ok) {
      const usage = z
        .object({
          usageMetadata: z.object({
            promptTokenCount: z.number().nonnegative(),
            totalTokenCount: z.number().nonnegative(),
          }),
        })
        .safeParse(
          await res
            .clone()
            .json()
            .catch(() => undefined),
        );
      if (usage.success) {
        const { promptTokenCount: i, totalTokenCount: n } =
          usage.data.usageMetadata;
        if (n >= i) {
          row.input += i;
          row.output += n - i;
          row.usd += (i * rates.input + (n - i) * rates.output) / 1e6;
          row.unknown--;
          row.reserved = Math.max(0, row.reserved - reserve);
        }
      }
    }
    save();
    return res;
  };
}
