import { afterEach, describe, expect, it, vi } from "vitest";
import { readEnvironment } from "../../src/config/env.js";
import { persistAssistantMessage } from "../../src/genie/conversation.service.js";
import { selectTools } from "../../src/genie/intent.js";
import { localizeMessage } from "../../src/genie/multilingual.js";
import {
  ProviderCallError,
  ProviderConcurrencyLimiter,
  createGeminiSemanticProvider,
  createSarvamSemanticProvider,
  runSemanticFailover,
  type SemanticProvider,
} from "../../src/genie/providers.js";
import { createGenieToolRegistry } from "../../src/genie/tool-registry.js";
import {
  runConversationToolLoop,
  toolSetToSpecs,
  type ConversationToolProvider,
} from "../../src/genie/tool-loop.js";
import { prisma } from "../../src/config/prisma.js";

describe("Phase 9.12 Production Failover & Recovery (Simulated Fault Injection)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("fails over from Gemini 429 rate-limit to Sarvam 200 semantic extraction", async () => {
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      // Gemini attempt 1 -> 429
      .mockResolvedValueOnce(new Response("rate limited", { status: 429, headers: { "retry-after": "0" } }))
      // Gemini attempt 2 -> 429
      .mockResolvedValueOnce(new Response("rate limited", { status: 429, headers: { "retry-after": "0" } }))
      // Sarvam -> 200 valid semantic frame
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: "read",
                    query: "Dosa",
                    cuisine: "South Indian",
                    diet: "veg",
                    excluded_allergens: [],
                    max_total: 350,
                    max_eta: null,
                    min_spice_level: null,
                    max_spice_level: null,
                    quantity: null,
                    referenceIndex: null,
                    clarificationQuestion: null,
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 120, completion_tokens: 30 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    vi.stubGlobal("fetch", fetchMock);
    const gemini = createGeminiSemanticProvider("gem-key", "gemini-2.5-flash");
    const sarvam = createSarvamSemanticProvider("sar-key", "sarvam-105b");

    const res = await runSemanticFailover(
      [gemini, sarvam],
      {
        systemPrompt: "sys",
        userPrompt: "veg dosa under 350",
        abortSignal: new AbortController().signal,
      },
      new ProviderConcurrencyLimiter(3),
    );

    expect(res.provider).toBe("sarvam");
    expect(res.frame.cuisine).toBe("South Indian");
    expect(res.frame.max_total).toBe(350);
  });

  it("fails over from invalid Sarvam JSON output to Groq fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>(async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "{not-valid-json" } }] }),
          { status: 200 },
        ),
      ),
    );
    const sarvamInvalid = createSarvamSemanticProvider("sar-key", "sarvam-105b");
    const groqFallback: SemanticProvider = {
      name: "groq",
      modelId: "openai/gpt-oss-120b",
      supportsToolLoop: true,
      isConfigured: () => true,
      async extract() {
        return {
          provider: "groq",
          modelId: "openai/gpt-oss-120b",
          frame: {
            intent: "read",
            query: null,
            cuisine: "Desserts",
            diet: null,
            excluded_allergens: [],
            max_total: 300,
            max_eta: null,
            min_spice_level: null,
            max_spice_level: null,
            quantity: null,
            referenceIndex: null,
            clarificationQuestion: null,
          },
          inputTokens: 90,
          outputTokens: 25,
        };
      },
    };

    const res = await runSemanticFailover([sarvamInvalid, groqFallback], {
      systemPrompt: "sys",
      userPrompt: "sweet under 300",
      abortSignal: new AbortController().signal,
    });
    expect(res.provider).toBe("groq");
    expect(res.frame.cuisine).toBe("Desserts");
  });

  it("fails over from Gemini tool-loop 500 failure to Groq tool-loop fallback before mutation", async () => {
    const executed: string[] = [];
    const registry = createGenieToolRegistry(async (name) => {
      executed.push(name);
      return { success: true, items: [{ id: "R001", name: "Spice Hub" }] };
    });

    const geminiFailing: ConversationToolProvider = {
      name: "gemini",
      modelId: "gemini-2.5-flash",
      supportsToolCalling: true,
      isConfigured: () => true,
      async step() {
        throw new ProviderCallError("gemini", 500, false, null, "server");
      },
    };
    let groqStep = 0;
    const groqToolFallback: ConversationToolProvider = {
      name: "groq",
      modelId: "openai/gpt-oss-120b",
      supportsToolCalling: true,
      isConfigured: () => true,
      async step() {
        groqStep++;
        if (groqStep === 1) {
          return {
            text: "",
            toolCalls: [{ id: "g1", name: "search_restaurants", rawArgs: { query: "paneer" } }],
            inputTokens: 50,
            outputTokens: 15,
            finishReason: "tool_calls",
          };
        }
        return {
          text: "Found Spice Hub.",
          toolCalls: [],
          inputTokens: 80,
          outputTokens: 12,
          finishReason: "stop",
        };
      },
    };

    const res = await runConversationToolLoop({
      providers: [geminiFailing, groqToolFallback],
      instructions: "Help",
      messages: [{ role: "user", content: "find paneer" }],
      tools: toolSetToSpecs(selectTools(registry, "read", false)),
      toolChoice: "auto",
      maxSteps: 3,
      maxToolCalls: 3,
      maxOutputTokens: 200,
      abortSignal: new AbortController().signal,
    });

    expect(res.provider).toBe("groq");
    expect(executed).toEqual(["search_restaurants"]);
  });

  it("throws ProviderCallError when all providers are unavailable, provides localized recoverable message, and keeps conversation unlocked", async () => {
    const down: SemanticProvider = {
      name: "gemini",
      modelId: "gemini-2.5-flash",
      supportsToolLoop: true,
      isConfigured: () => true,
      async extract() {
        throw new ProviderCallError("gemini", 503, false, null, "server");
      },
    };

    await expect(
      runSemanticFailover([down], {
        systemPrompt: "sys",
        userPrompt: "నాకు స్వీట్ కావాలి",
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(ProviderCallError);

    expect(localizeMessage("te", "provider_unavailable")).toContain("ఏఐ సేవ");
    expect(localizeMessage("hi-Latn", "rate_limited")).toContain("busy");

    // Conversation remains usable if persistence unlocks activeTurnId on failure
    const unlockSpy = vi.spyOn(prisma.genieConversation, "updateMany").mockResolvedValue({ count: 1 });
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("db hiccup"));
    await expect(
      persistAssistantMessage("c-912", "m-912", "fallback", { mcpToolCalls: 0, latencyMs: 10 }, []),
    ).rejects.toThrow("db hiccup");
    expect(unlockSpy).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("keeps SARVAM_TOOL_CALLING_ENABLED=false by default in environment config", () => {
    const env = readEnvironment({});
    expect(env.sarvamToolCallingEnabled).toBe(false);
  });
});
