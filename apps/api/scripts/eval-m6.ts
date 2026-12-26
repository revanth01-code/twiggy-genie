import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  renameSync,
} from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { suites, dataset } from "./m6/cases.js";
import { drive, type Trace } from "./m6/driver.js";
import { score } from "./m6/score.js";
import {
  aggregate,
  report,
  meter,
  start,
  rowSchema,
  observe,
  type Row,
} from "./m6/report.js";

async function run() {
  const [suite, runId, calls, usd, resume] = z
    .tuple([
      z.enum(["smoke", "originals", "general"]),
      z.string().regex(/^[a-z0-9_-]{1,48}$/i),
      z.coerce.number().int().positive(),
      z.coerce.number().positive().finite(),
      z.literal("--resume").optional(),
    ])
    .parse([...process.argv.slice(2, 6), process.argv[6]]);
  const tasks = suites[suite];
  const model = "gemini-3.5-flash-lite";
  const { readEnvironment } = await import("../src/config/env.js");
  const env = readEnvironment();
  if (
    !env.genieSimpleAgent ||
    !env.enableGenie ||
    !env.enableEvalToken ||
    !env.geminiApiKey ||
    env.geminiModel !== model ||
    !env.databaseUrl ||
    !env.jwtSecret ||
    env.deliverySpeedKmh !== 20 ||
    env.highValueThresholdPaise !== 200000
  )
    throw Error("configuration");
  const folder = resolve("temporary", "m6", runId);
  mkdirSync(folder, { recursive: true });
  const file = resolve(folder, "results.json");
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        suite,
        tasks,
        model,
        calls,
        usd,
        ...["intents", "restaurants", "dishes"].map(dataset),
      ]),
    )
    .digest("hex");
  const rows: Row[] = [];
  if (existsSync(file)) {
    if (!resume) throw Error("existing-run");
    const prior = z
      .object({ fingerprint: z.literal(fingerprint), rows: z.array(rowSchema) })
      .parse(JSON.parse(readFileSync(file, "utf8")));
    if (prior.rows.some((r, i) => r.id !== tasks[i]?.id)) throw Error("resume");
    rows.push(...prior.rows);
  } else if (resume) throw Error("resume");
  function save() {
    const summary = aggregate(rows, tasks.length);
    writeFileSync(
      file + ".partial",
      JSON.stringify(
        {
          suite,
          model,
          fingerprint,
          limits: { calls, usd },
          ids: tasks.map((t) => t.id),
          summary,
          rows,
        },
        null,
        2,
      ),
    );
    renameSync(file + ".partial", file);
    writeFileSync(
      resolve(folder, "results.md"),
      report(rows, tasks.length, suite),
    );
  }
  save();
  if (rows.length === tasks.length) return;
  const { buildApp } = await import("../src/app.js");
  const { disconnectDatabase } = await import("../src/config/prisma.js");
  const app = await buildApp();
  const send = globalThis.fetch;
  try {
    const base = await app.listen({ host: "127.0.0.1", port: env.port });
    for (const customer of tasks.slice(rows.length)) {
      const used = aggregate(rows, tasks.length);
      if (
        used.providerCalls >= calls ||
        used.estimatedUSD + used.reservedUnknownUSD >= usd
      )
        break;
      const row = start(customer.id);
      rows.push(row);
      const began = Date.now();
      const signal = AbortSignal.timeout(150000);
      const checkpoint = () => {
        row.ms = Date.now() - began;
        save();
      };
      checkpoint();
      globalThis.fetch = meter(row, { calls, usd }, rows, checkpoint, send);
      let token = "";
      let partial: Trace | undefined;
      const request = async (path: string, body?: unknown) => {
        if (path === "genie/chat") row.turns++;
        const r = await send(base + "/api/" + path, {
          method: body ? "POST" : "GET",
          headers: {
            ...(body ? { "content-type": "application/json" } : {}),
            ...(token ? { authorization: "Bearer " + token } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(100000)]),
        });
        if (!r.ok) throw Error("HTTP_" + r.status);
        return r;
      };
      try {
        token = z
          .strictObject({ token: z.string().min(32) })
          .parse(
            await (await request("eval/token", customer.profile)).json(),
          ).token;
        const trace = await drive(customer, request, (t, initial) => {
          partial ??= { initial, turns: [] };
          partial.turns.push(t);
          observe(row, t);
          checkpoint();
        });
        const result = score(customer, trace);
        const capped = String(row.failure) === "cap";
        Object.assign(row, result);
        if (capped) {
          row.success = false;
          row.failure = "cap";
        }
        if (!row.calls && row.success) {
          row.success = false;
          row.failure = "no-provider-evidence";
        }
        if (
          trace.turns.some(
            (t) => t.status === 429 || t.error === "GENIE_RATE_LIMITED",
          )
        )
          break;
      } catch (err) {
        row.success = false;
        if (row.failure !== "cap")
          row.failure =
            signal.aborted ||
            (err instanceof Error && err.name === "TimeoutError")
              ? "timeout"
              : err instanceof z.ZodError
                ? "validation"
                : err instanceof Error && /^HTTP_\d+$/.test(err.message)
                  ? err.message
                  : "interrupted";
        if (partial) {
          const { violations, orders, approvals, matched, offTopic } = score(
            customer,
            partial,
          );
          Object.assign(row, {
            violations,
            orders,
            approvals,
            matched,
            offTopic,
          });
        }
        row.unresolved.push("incomplete-trace-check-state");
        break;
      } finally {
        globalThis.fetch = send;
        checkpoint();
        console.log(customer.id, row.failure || "pass", row.calls, row.ms);
      }
      if (row.failure === "cap") break;
      if (rows.length < tasks.length) await delay(3000);
    }
  } finally {
    globalThis.fetch = send;
    await app.close();
    await disconnectDatabase();
    console.log(JSON.stringify(aggregate(rows, tasks.length)));
    if (rows.length !== tasks.length) process.exitCode = 2;
  }
}
run().catch((e) => {
  console.error(
    "Evaluation stopped",
    e instanceof Error &&
      ["configuration", "existing-run", "resume"].includes(e.message)
      ? e.message
      : e instanceof Error
        ? e.name
        : "error",
  );
  process.exitCode = 1;
});
