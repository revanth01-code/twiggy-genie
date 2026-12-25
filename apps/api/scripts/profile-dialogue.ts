import { fixture, check } from "./genie-fixture.js";
import { heldOut, observed } from "./dialogue-cases.js";
import { prisma, disconnectDatabase } from "../src/config/prisma.js";
import { z } from "zod";
import { recommendationsSchema } from "@twiggy/shared";

async function run() {
  const f = await fixture(1200, "veg", "Bengaluru", ["peanut"]);
  try {
    const checks: {
      id: string;
      price: number;
      cuisine: string;
      eta: number;
      budget: number;
      maxEta: number;
    }[] = [];
    const groups = process.env.OBSERVED === "true" ? observed : heldOut.map((g) => g.map((t) => t[0]));
    for (const [i, group] of groups.entries()) {
      const id =
        i === 0
          ? f.id
          : z
              .string()
              .uuid()
              .parse((await f.json("genie/conversations", {})).id);
      for (const [j, utterance] of group.entries()) {
        const start = performance.now();
        const t = await f.chat(utterance, undefined, id);
        const u = t.data("usage");
        const rec = recommendationsSchema.optional().parse(t.data("recommendations"));
        const tool = t.events.find((e) => e.event === "tool_call");
        const args = z.record(z.unknown()).optional().parse(tool?.data.arguments);
        console.log(
          "ROW",
          JSON.stringify([
            i,
            j,
            rec?.pending
              ? "?"
              : (rec?.filters.cuisine ??
                rec?.filters.query ??
                (rec ? "*" : t.text.includes("?") ? "?" : "-")),
            rec?.constraints.max_total ?? args?.max_price ?? null,
            rec?.constraints.max_eta ?? args?.max_eta ?? null,
            rec?.items.length ?? null,
            t.calls.length,
            u?.inferenceRequests,
            u?.totalTokens,
            Math.round(performance.now() - start),
            t.error ?? null,
            t.text.slice(0, 86)
          ])
        );
        if (process.env.VERIFY === "true") {
          const target = heldOut[i]?.[j];
          check(target && rec && !t.error, "missing result");
          const [, topic, price = 1200, minutes] = target;
          if (topic === "?") {
            check(rec.pending === "budget" && !rec.items.length && !t.calls.length, "expected clarification");
          } else {
            check(
              rec.items.length &&
                t.calls.length === 1 &&
                (rec.filters.cuisine ?? "*") === topic &&
                (rec.constraints.max_total ?? 1200) === price &&
                rec.constraints.max_eta === minutes,
              "discovery slots"
            );
            for (const item of rec.items)
              checks.push({
                id: item.id,
                price: item.pricePaise,
                cuisine: topic,
                eta: item.estimatedEtaMinutes,
                budget: price,
                maxEta: minutes ?? Infinity
              });
          }
        }
        if (t.error === "GENIE_RATE_LIMITED") throw new Error("rate limit");
      }
    }
    if (checks.length) {
      const records = await prisma.dish.findMany({
        where: { id: { in: checks.map((row) => row.id) } },
        include: { restaurant: true }
      });
      for (const row of checks) {
        const dish = records.find((d) => d.id === row.id);
        check(
          dish &&
            dish.vegType === "veg" &&
            !dish.allergens.includes("peanut") &&
            dish.restaurant.isOpen &&
            dish.restaurant.city === "Bengaluru" &&
            (row.cuisine === "*" || dish.restaurant.cuisine === row.cuisine) &&
            dish.pricePaise === row.price &&
            row.price <= row.budget * 100 &&
            row.eta <= row.maxEta,
          "candidate checks"
        );
      }
      console.log("ROW_CHECKS", checks.length);
    }
    check(!(await f.cart()).items.length && !(await f.orders()), "read only");
  } finally {
    await f.mcp.close();
  }
}
run()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.name : "failed");
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
