import { describe, expect, it, vi } from "vitest";
import { isPureApproval, type Recommendations } from "@twiggy/shared";
import {
  createGeminiSemanticProvider,
  createSarvamSemanticProvider,
  runSemanticFailover,
  type SemanticProvider,
} from "../../src/genie/providers.js";
import {
  detectLanguage,
  extractSemanticFrame,
  localizeMessage,
  mapSemanticFrameToRoute,
  resolveConversationLanguage,
  semanticFrameSchema,
} from "../../src/genie/multilingual.js";
import { interpret } from "../../src/genie/query.js";

const samplePrev: Recommendations = {
  source: "turn-1",
  items: [
    {
      id: "D0401",
      name: "Masala Dosa",
      restaurantId: "R010",
      restaurantName: "Tiffin Hub 10",
      pricePaise: 18000,
      estimatedEtaMinutes: 20,
    },
    {
      id: "D0402",
      name: "Medu Vada",
      restaurantId: "R010",
      restaurantName: "Tiffin Hub 10",
      pricePaise: 16000,
      estimatedEtaMinutes: 20,
    },
  ],
  filters: { cuisine: "South Indian" },
  constraints: { max_total: 400 },
};

describe("Phase 9.7 multilingual NLP upgrade", () => {
  it("detects supported scripts and Romanized varieties at zero token cost", () => {
    expect(detectLanguage("Find me something sweet")).toBe("en");
    expect(detectLanguage("३०० रुपये के अंदर शाकाहारी खाना दिखाओ")).toBe("hi");
    expect(detectLanguage("Bhai kuch meetha dikhao 400 ke andar")).toBe("hi-Latn");
    expect(detectLanguage("రుచిగా ఉండే వెజ్ ఫుడ్ చూపించు")).toBe("te");
    expect(detectLanguage("Naaku spicy food kavali")).toBe("te-Latn");
    expect(detectLanguage("Konjam kammi spicy venum")).toBe("ta");
    expect(detectLanguage("₹400 ಒಳಗೆ ಸಸ್ಯಾಹಾರಿ ಊಟ ತೋರಿಸು")).toBe("kn");
    expect(detectLanguage("₹350 ന് താഴെ വെജ് ഭക്ഷണം കാണിക്കൂ")).toBe("ml");
  });

  it("localizes verified messages without fabricating catalogue data", () => {
    expect(localizeMessage("en", "order_placed")).toBe("Your order was placed successfully.");
    expect(localizeMessage("te", "order_placed")).toContain("ఆర్డర్");
    expect(localizeMessage("te-Latn", "preview_confirm", {
      items: "1 × Masala Dosa",
      restaurant: "Tiffin Hub 10",
      total: 180,
      eta: 20,
    })).toContain("Tiffin Hub 10");
  });

  it("expands pure approvals across Indian languages while rejecting modified approvals", () => {
    expect(isPureApproval("అవును ఆర్డర్ కన్ఫర్మ్ చేయి")).toBe(true);
    expect(isPureApproval("sare order confirm cheyyi")).toBe(true);
    expect(isPureApproval("haan order confirm kar do")).toBe(true);
    expect(isPureApproval("confirm cheyyi kani quantity 2 pettu")).toBe(false);
    expect(isPureApproval("yes, but make it two")).toBe(false);
  });

  it("excludes checkout authorization from semanticFrameSchema and maps frames safely", () => {
    expect(
      semanticFrameSchema.safeParse({
        intent: "approve",
        query: null,
        cuisine: null,
        diet: null,
        excluded_allergens: [],
        max_total: null,
        max_eta: null,
        min_spice_level: null,
        max_spice_level: null,
        quantity: null,
        referenceIndex: null,
        clarificationQuestion: null,
      }).success,
    ).toBe(false);

    const selected = mapSemanticFrameToRoute(
      {
        intent: "add",
        query: null,
        cuisine: null,
        diet: null,
        excluded_allergens: [],
        max_total: null,
        max_eta: null,
        min_spice_level: null,
        max_spice_level: null,
        quantity: 1,
        referenceIndex: 0,
        clarificationQuestion: null,
      },
      "Second option vaddu, first one kavali",
      "te-Latn",
      samplePrev,
    );
    expect(selected).toMatchObject({
      intent: "add",
      route: "select",
      dishId: "D0401",
      reference: "turn-1",
      constraints: { max_total: 400 },
    });

    const etaOnly = mapSemanticFrameToRoute(
      {
        intent: "read",
        query: null,
        cuisine: null,
        diet: null,
        excluded_allergens: ["peanut"],
        max_total: 500,
        max_eta: 30,
        min_spice_level: null,
        max_spice_level: null,
        quantity: 3,
        referenceIndex: null,
        clarificationQuestion: null,
      },
      "Three people, under ₹500",
      "en",
    );
    expect(etaOnly).toMatchObject({
      intent: "read",
      route: "search",
      quantity: 3,
      constraints: { max_total: 500, max_eta: 30, excluded_allergens: ["peanut"] },
    });
  });

  it("keeps Tier 1 deterministic fast-paths intact for English and Hinglish", () => {
    expect(interpret("Bhai kuch meetha dikhao 400 ke andar")).toMatchObject({
      route: "search",
      search: { cuisine: "Desserts" },
      constraints: { max_total: 400 },
    });
    expect(interpret("For 800?", samplePrev)).toMatchObject({
      route: "search",
      search: { cuisine: "South Indian" },
      constraints: { max_total: 800 },
    });
    expect(interpret("Make it two")).toMatchObject({
      route: "edit",
      quantity: 2,
    });
    expect(interpret("No peanuts")).toMatchObject({
      route: "search",
      constraints: { excluded_allergens: ["peanut"] },
    });
    expect(interpret("Find me something sweet")).toMatchObject({
      route: "search",
      search: { cuisine: "Desserts" },
    });
  });

  it("preserves user language across short multi-turn follow-ups and localizes errors", () => {
    expect(
      resolveConversationLanguage("yes", [
        { role: "USER", content: "రుచిగా ఉండే వెజ్ ఫుడ్ చూపించు" },
      ]),
    ).toBe("te");
    expect(
      resolveConversationLanguage("For 800?", [
        { role: "USER", content: "Naaku spicy food kavali" },
      ]),
    ).toBe("te-Latn");
    expect(localizeMessage("te", "rate_limited")).toContain("ఏఐ");
    expect(localizeMessage("hi", "timeout")).toContain("समय");
    expect(localizeMessage("en", "provider_unavailable")).toBe(
      "The AI service is temporarily unavailable.",
    );
  });

  it("rejects negated, ambiguous, embedded, and modified approvals", () => {
    for (const phrase of [
      "don't confirm",
      "confirm mat karo",
      "confirm cheyyaku",
      "haan",
      "ok",
      "sare",
      "I said yes earlier, now show dosa",
      "ok yes confirm cheyyi and add vada",
      "yes, but make it two",
      "confirm cheyyi kani quantity 2 pettu",
    ]) {
      expect(isPureApproval(phrase)).toBe(false);
    }
  });

  it("strips generic dish words like 'spicy food' from query while keeping spice constraints", () => {
    const mapped = mapSemanticFrameToRoute(
      {
        intent: "read",
        query: "spicy food",
        cuisine: null,
        diet: null,
        excluded_allergens: [],
        max_total: null,
        max_eta: null,
        min_spice_level: 3,
        max_spice_level: null,
        quantity: null,
        referenceIndex: null,
        clarificationQuestion: null,
      },
      "Naaku spicy food kavali",
      "te-Latn",
    );
    expect(mapped.search).toEqual({});
    expect(mapped.constraints).toEqual({ min_spice_level: 3 });
  });

  it("fails fast on Retry-After > 60s and fails over from Gemini 429 to Sarvam 200 without leaking keys (mocked fetch)", async () => {
    const origFetch = globalThis.fetch;
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (u.includes("generativelanguage.googleapis.com")) {
          // Verify API key is sent in header, never in URL
          expect(u).not.toContain("secret-gemini-key");
          expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("secret-gemini-key");
          return new Response(JSON.stringify({ error: { message: "quota exhausted" } }), {
            status: 429,
            headers: { "retry-after": "864", "content-type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: "read",
                    query: null,
                    cuisine: null,
                    diet: null,
                    excluded_allergens: [],
                    max_total: null,
                    max_eta: null,
                    min_spice_level: 3,
                    max_spice_level: null,
                    quantity: null,
                    referenceIndex: null,
                    clarificationQuestion: null,
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 35 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const res = await extractSemanticFrame({
        env: {
          geminiApiKey: "secret-gemini-key",
          geminiModel: "gemini-2.5-flash",
          sarvamApiKey: "secret-sarvam-key",
          sarvamModel: "sarvam-105b",
          groqApiKey: undefined,
          llmModel: "openai/gpt-oss-120b",
          semanticProviderOrder: ["gemini", "sarvam", "groq"],
        },
        text: "Naaku spicy food kavali",
        abortSignal: AbortSignal.timeout(5000),
      });

      expect(res.provider).toBe("sarvam");
      expect(res.modelId).toBe("sarvam-105b");
      expect(res.frame.min_spice_level).toBe(3);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const logged = logSpy.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(logged).not.toContain("secret-gemini-key");
      expect(logged).not.toContain("secret-sarvam-key");
      expect(logged).toContain("semantic_provider_failover");
      expect(logged).toContain("semantic_provider_success");
    } finally {
      globalThis.fetch = origFetch;
      logSpy.mockRestore();
    }
  });

  it("does not retry invalid credentials (401) and fails over on Sarvam malformed JSON", async () => {
    const origFetch = globalThis.fetch;
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      let geminiCalls = 0;
      let sarvamCalls = 0;
      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes("generativelanguage.googleapis.com")) {
          geminiCalls++;
          return new Response("unauthorized", { status: 401 });
        }
        sarvamCalls++;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "{\"intent\":\"read\",\"max_total\":0" } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as unknown as typeof fetch;

      const gemini = createGeminiSemanticProvider("bad-key", "gemini-2.5-flash");
      const sarvam = createSarvamSemanticProvider("sarvam-key", "sarvam-105b");
      const tertiary: SemanticProvider = {
        name: "groq",
        modelId: "openai/gpt-oss-120b",
        supportsToolLoop: true,
        isConfigured: () => true,
        extract: async () => ({
          provider: "groq",
          modelId: "openai/gpt-oss-120b",
          frame: {
            intent: "read",
            query: null,
            cuisine: "Desserts",
            diet: null,
            excluded_allergens: [],
            max_total: 400,
            max_eta: null,
            min_spice_level: null,
            max_spice_level: null,
            quantity: null,
            referenceIndex: null,
            clarificationQuestion: null,
          },
          inputTokens: 100,
          outputTokens: 30,
        }),
      };

      const res = await runSemanticFailover([gemini, sarvam, tertiary], {
        systemPrompt: "test",
        userPrompt: "sweet",
        abortSignal: AbortSignal.timeout(5000),
      });
      expect(geminiCalls).toBe(1); // 401 auth error is never retried
      expect(sarvamCalls).toBe(1); // malformed JSON is never retried
      expect(res.provider).toBe("groq");
      expect(res.frame.cuisine).toBe("Desserts");
    } finally {
      globalThis.fetch = origFetch;
      logSpy.mockRestore();
    }
  });
});
