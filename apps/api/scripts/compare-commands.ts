// Research-only strategy B. The model can issue one discovery command, never a mutation.
import { generateText, Output } from "ai";
import { createGroq } from "@ai-sdk/groq";
import { z } from "zod";
import { fixture, check } from "./genie-fixture.js";
import { heldOut } from "./dialogue-cases.js";
import { readEnvironment } from "../src/config/env.js";
import { disconnectDatabase } from "../src/config/prisma.js";
import { cuisines } from "../src/genie/vocabulary.js";

const command = z
  .object({
    intent: z.enum(["search", "clarify"]),
    cuisine: z.string().nullable(),
    budgetINR: z.number().nullable(),
    minutes: z.number().nullable(),
    pending: z.enum(["budget", "eta", "topic", "none"]),
  })
  .strict();
async function run() {
  const env = readEnvironment();
  const groq = createGroq({ apiKey: env.groqApiKey });
  const f = await fixture(1200, "veg", "Bengaluru", ["peanut"]);
  try {
    for (const [i, dialogue] of heldOut.entries()) {
      let previous: z.infer<typeof command> | null = null;
      for (const [j, [message]] of dialogue.entries()) {
        if (i * 10 + j < Number(process.env.FROM_TURN ?? 0)) continue;
        const start = performance.now();
        try {
          const r = await generateText({
            model: groq(env.llmModel),
            output: Output.object({ schema: command }),
            providerOptions: {
              groq: { structuredOutputs: true, strictJsonSchema: true },
            },
            system:
              "Interpret a food discovery turn. Use only these cuisines or null for open discovery: " +
              cuisines.join(", ") +
              ". Resolve typos and Hinglish. Carry temporary limits and cuisine for refinements, replace explicitly changed limits and reset on a new topic. Use a number for a pending parameter. Clarify missing or ambiguous restrictions. Use null where absent. Never order.",
            prompt: JSON.stringify({ previous, message }),
            maxRetries: 0,
            maxOutputTokens: 512,
            temperature: 0,
            abortSignal: AbortSignal.timeout(30000),
          });
          const ms = Math.round(performance.now() - start);
          const out = command.parse(r.output);
          const args = z
            .object({
              cuisine: z
                .string()
                .refine((v) => cuisines.includes(v))
                .optional(),
              max_price: z.number().int().positive().optional(),
              max_eta: z.number().int().positive().optional(),
            })
            .parse({
              cuisine: out.cuisine ?? undefined,
              max_price: out.budgetINR ?? undefined,
              max_eta: out.minutes ?? undefined,
            });
          const search = out.intent === "search";
          let n = null;
          if (search) {
            const data = await f.tool("search_restaurants", args);
            const rows = z
              .array(
                z.object({
                  eligibleDishSummaries: z.array(
                    z.object({
                      pricePaise: z.number(),
                      estimatedEtaMinutes: z.number(),
                    }),
                  ),
                }),
              )
              .parse(data.items);
            n = rows.length;
          }
          previous = out;
          console.log(
            "ROW",
            JSON.stringify([
              i,
              j,
              search ? (out.cuisine ?? "*") : "?",
              out.budgetINR,
              out.minutes,
              n,
              Number(search),
              1,
              r.usage.totalTokens,
              Math.round(performance.now() - start),
              null,
              ms,
              out.pending,
            ]),
          );
        } catch (e) {
          const status = z.object({ statusCode: z.number() }).safeParse(e);
          console.log(
            "command failure",
            i,
            j,
            e instanceof Error ? e.name : "unknown",
            status.data?.statusCode,
          );
          console.log(
            "ROW",
            JSON.stringify([
              i,
              j,
              "!",
              null,
              null,
              null,
              0,
              1,
              null,
              Math.round(performance.now() - start),
              status.data?.statusCode ?? "invalid",
            ]),
          );
          if (status.data?.statusCode === 429) throw e;
        }
      }
    }
    check(!(await f.cart()).items.length && !(await f.orders()), "read only");
  } finally {
    await f.mcp.close();
  }
}
run()
  .catch(() => {
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
