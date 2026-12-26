import { describe, expect, it } from "vitest";
import { isPureApproval } from "@twiggy/shared";
import { approvalIncludesModification } from "../../src/genie/confirmation-controller.js";
import {
  localizeMessage,
  resolveConversationLanguage,
  type SupportedLang,
} from "../../src/genie/multilingual.js";
import {
  ProviderConcurrencyLimiter,
  computeBackoffMs,
} from "../../src/genie/providers.js";

describe("Phase 9.11 Production Readiness & Reliability", () => {
  it("enforces bounded per-provider concurrency and releases slots on error or abort", async () => {
    const limiter = new ProviderConcurrencyLimiter(2);
    let active = 0;
    let maxObserved = 0;

    const tasks = Array.from({ length: 6 }, async (_, idx) => {
      const release = await limiter.acquire("gemini");
      active++;
      maxObserved = Math.max(maxObserved, active);
      try {
        await new Promise((r) => setTimeout(r, 15));
        if (idx === 1) throw new Error("transient failure");
      } finally {
        active--;
        release();
      }
    });

    const settled = await Promise.allSettled(tasks);
    expect(maxObserved).toBeLessThanOrEqual(2);
    expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(5);
    expect(settled.filter((s) => s.status === "rejected")).toHaveLength(1);
    expect(active).toBe(0);

    const ac = new AbortController();
    ac.abort();
    await expect(limiter.acquire("gemini", ac.signal)).rejects.toMatchObject({
      category: "timeout",
    });
  });

  it("computes bounded exponential backoff with jitter and Retry-After awareness", () => {
    expect(computeBackoffMs(0, 4000, 1000, 15_000)).toBe(4000);
    expect(computeBackoffMs(0, 60_000, 1000, 15_000)).toBe(15_000);
    expect(computeBackoffMs(0, 100, 1000, 15_000)).toBe(500);
    for (let i = 0; i < 10; i++) {
      const ms = computeBackoffMs(2, null, 1000, 15_000); // exp = 4000 -> [2000, 4000]
      expect(ms).toBeGreaterThanOrEqual(2000);
      expect(ms).toBeLessThanOrEqual(4000);
    }
  });

  it("preserves conversation language across short follow-ups and localizes verified cart summaries", () => {
    const history = [{ role: "USER", content: "రుచిగా ఉండే వెజ్ ఫుడ్ చూపించు" }];
    for (const followUp of [
      "Make it two",
      "Same budget",
      "The second one",
      "Show my cart",
      "Remove the first one",
    ]) {
      expect(resolveConversationLanguage(followUp, history)).toBe("te");
    }

    const langs: SupportedLang[] = ["en", "hi", "hi-Latn", "te", "te-Latn", "ta", "kn", "ml"];
    for (const lang of langs) {
      const summary = localizeMessage(lang, "cart_summary", { items: "2 × Dosa", total: 360 });
      expect(summary).toContain("2 × Dosa");
      expect(summary).toContain("360");
      expect(localizeMessage(lang, "cart_empty").length).toBeGreaterThan(5);
    }
  });

  it("never authorizes modified or conditional approvals as checkout confirmation", () => {
    const blocked = [
      "Yes, but make it two",
      "Confirm only if under 300",
      "Haan, lekin quantity 2 kar do",
      "Sare kani rendu plates cheyyi",
      "సరే కానీ రెండు ప్లేట్లు చెయ్యి",
    ];
    for (const msg of blocked) {
      expect(isPureApproval(msg)).toBe(false);
      expect(approvalIncludesModification(msg)).toBe(true);
    }
  });
});
