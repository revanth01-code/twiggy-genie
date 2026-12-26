import { describe, expect, it, vi } from "vitest";
import { readEnvironment } from "../../src/config/env.js";
import { selectTools } from "../../src/genie/intent.js";
import { ProviderCallError } from "../../src/genie/providers.js";
import { createGenieToolRegistry } from "../../src/genie/tool-registry.js";
import {
  ToolLoopError,
  createGeminiToolLoopProvider,
  createSarvamToolLoopProvider,
  runConversationToolLoop,
  toolSetToSpecs,
  zodToToolJsonSchema,
  type ConversationToolProvider,
} from "../../src/genie/tool-loop.js";

describe("Phase 9.9C ConversationToolProvider & Tool-Loop Safety", () => {
  it("separates CONVERSATION_TOOL_PROVIDER_ORDER from SEMANTIC_PROVIDER_ORDER and disables Sarvam tool calling by default", () => {
    const env = readEnvironment({
      GEMINI_API_KEY: "g-key",
      SARVAM_API_KEY: "s-key",
      GROQ_API_KEY: "q-key",
    });
    expect(env.semanticProviderOrder).toEqual(["gemini", "sarvam", "groq"]);
    expect(env.conversationToolProviderOrder).toEqual(["gemini", "groq"]);
    expect(env.sarvamToolCallingEnabled).toBe(false);

    const sarvamDisabled = createSarvamToolLoopProvider("s-key", "sarvam-105b", env.sarvamToolCallingEnabled);
    expect(sarvamDisabled.supportsToolCalling).toBe(false);
    expect(sarvamDisabled.isConfigured()).toBe(false);
  });

  it("flattens update_cart discriminatedUnion for Gemini schema without losing local Zod validation", () => {
    const registry = createGenieToolRegistry(async () => ({ success: true }));
    const specs = toolSetToSpecs(selectTools(registry, "set_quantity", true));
    expect(specs.map((s) => s.name)).toEqual(["update_cart"]);

    const geminiSchema = zodToToolJsonSchema(specs[0]!.inputSchema, true);
    expect(geminiSchema.type).toBe("OBJECT");
    const props = geminiSchema.properties as Record<string, Record<string, unknown>>;
    expect(props.operation?.enum).toEqual(["set_quantity", "remove", "swap", "clear"]);
    expect(specs[0]!.inputSchema.safeParse({ operation: "set_quantity", dish_id: "D0001", quantity: 2 }).success).toBe(true);
    expect(specs[0]!.inputSchema.safeParse({ operation: "set_quantity", dish_id: "BAD", quantity: 2 }).success).toBe(false);
  });

  it("executes Gemini multi-step tool calls and preserves functionResponse and multilingual context", async () => {
    const requests: Array<Record<string, unknown>> = [];
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: "search_restaurants",
                        args: { query: "biryani", max_price: 500 },
                      },
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      })
      .mockImplementationOnce(async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: { parts: [{ text: "Ye lijiye Veg Biryani ₹250 mein." }] },
              },
            ],
            usageMetadata: { promptTokenCount: 160, candidatesTokenCount: 18 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

    const mcpCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const registry = createGenieToolRegistry(async (name, args) => {
      mcpCalls.push({ name, args });
      return { success: true, items: [{ id: "R001", name: "Spice Hub" }] };
    });

    const gemini = createGeminiToolLoopProvider("gem-test-key", "gemini-2.5-flash", fetchMock);
    const result = await runConversationToolLoop({
      providers: [gemini],
      instructions: "Help the user.",
      messages: [
        { role: "user", content: "Second one? Same restaurant" },
        { role: "assistant", content: "Which dish would you like?" },
        { role: "user", content: "Make it two, change that to biryani" },
      ],
      tools: toolSetToSpecs(selectTools(registry, "read", false)),
      toolChoice: "auto",
      maxSteps: 4,
      maxToolCalls: 4,
      maxOutputTokens: 256,
      abortSignal: new AbortController().signal,
    });

    expect(result.provider).toBe("gemini");
    expect(result.text).toContain("Veg Biryani");
    expect(result.inputTokens).toBe(260);
    expect(result.outputTokens).toBe(38);
    expect(mcpCalls).toEqual([{ name: "search_restaurants", args: { query: "biryani", max_price: 500 } }]);
    const secondReqContents = requests[1]!.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    expect(secondReqContents[0]!.parts[0]!.text).toBe("Second one? Same restaurant");
    expect(secondReqContents.some((c) => c.role === "user" && c.parts.some((p) => "functionResponse" in p))).toBe(true);
  });

  it("rejects invented/disallowed tools (including place_order) and invalid Zod arguments before execution", async () => {
    const executed: string[] = [];
    const registry = createGenieToolRegistry(async (name) => {
      executed.push(name);
      return { success: true };
    });
    const readTools = toolSetToSpecs(selectTools(registry, "read", false));

    const inventedToolProvider: ConversationToolProvider = {
      name: "gemini",
      modelId: "gemini-2.5-flash",
      supportsToolCalling: true,
      isConfigured: () => true,
      async step() {
        return {
          text: "",
          toolCalls: [{ id: "c1", name: "place_order", rawArgs: {} }],
          inputTokens: 10,
          outputTokens: 5,
          finishReason: "STOP",
        };
      },
    };

    await expect(
      runConversationToolLoop({
        providers: [inventedToolProvider],
        instructions: "Help",
        messages: [{ role: "user", content: "order now" }],
        tools: readTools,
        toolChoice: "auto",
        maxSteps: 2,
        maxToolCalls: 2,
        maxOutputTokens: 100,
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "INVALID_TOOL_ARGUMENTS" });
    expect(executed).toEqual([]);

    const badArgsProvider: ConversationToolProvider = {
      name: "gemini",
      modelId: "gemini-2.5-flash",
      supportsToolCalling: true,
      isConfigured: () => true,
      async step() {
        return {
          text: "",
          toolCalls: [{ id: "c2", name: "add_to_cart", rawArgs: { dish_id: "INVALID", quantity: 99 } }],
          inputTokens: 10,
          outputTokens: 5,
          finishReason: "STOP",
        };
      },
    };

    await expect(
      runConversationToolLoop({
        providers: [badArgsProvider],
        instructions: "Help",
        messages: [{ role: "user", content: "add it" }],
        tools: toolSetToSpecs(selectTools(registry, "add", true)),
        toolChoice: "required",
        maxSteps: 1,
        maxToolCalls: 2,
        maxOutputTokens: 100,
        abortSignal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "INVALID_TOOL_ARGUMENTS" });
    expect(executed).toEqual([]);
  });

  it("fails over before mutation on 401/429/500/malformed without duplicating calls", async () => {
    const primaryCalls = vi.fn(async () => {
      throw new ProviderCallError("gemini", 401, false, null, "auth");
    });
    const sarvamMalformedFetch = vi.fn<typeof globalThis.fetch>(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [{ id: "s1", function: { name: "search_restaurants", arguments: "{broken" } }],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const groqFallback: ConversationToolProvider = {
      name: "groq",
      modelId: "openai/gpt-oss-120b",
      supportsToolCalling: true,
      isConfigured: () => true,
      async step() {
        return {
          text: "Found 2 restaurants.",
          toolCalls: [],
          inputTokens: 30,
          outputTokens: 12,
          finishReason: "stop",
        };
      },
    };

    const result = await runConversationToolLoop({
      providers: [
        {
          name: "gemini",
          modelId: "gemini-2.5-flash",
          supportsToolCalling: true,
          isConfigured: () => true,
          step: primaryCalls,
        },
        createSarvamToolLoopProvider("sarvam-key", "sarvam-105b", true, sarvamMalformedFetch),
        groqFallback,
      ],
      instructions: "Help",
      messages: [{ role: "user", content: "show veg food" }],
      tools: [],
      toolChoice: "auto",
      maxSteps: 2,
      maxToolCalls: 2,
      maxOutputTokens: 100,
      abortSignal: new AbortController().signal,
    });

    expect(primaryCalls).toHaveBeenCalledTimes(1); // 401 is not retried
    expect(sarvamMalformedFetch).toHaveBeenCalledTimes(1); // malformed is not retried
    expect(result.provider).toBe("groq");
    expect(result.text).toBe("Found 2 restaurants.");
  });

  it("prohibits failover and replay once a state-mutating tool has been dispatched", async () => {
    const executed: string[] = [];
    const registry = createGenieToolRegistry(async (name) => {
      executed.push(name);
      if (name === "set_order_constraints") {
        throw new Error("downstream MCP failure after dispatch");
      }
      return { success: true };
    });

    const primary: ConversationToolProvider = {
      name: "gemini",
      modelId: "gemini-2.5-flash",
      supportsToolCalling: true,
      isConfigured: () => true,
      async step() {
        return {
          text: "",
          toolCalls: [{ id: "m1", name: "set_order_constraints", rawArgs: { max_total: 400 } }],
          inputTokens: 20,
          outputTokens: 10,
          finishReason: "STOP",
        };
      },
    };
    const secondaryStep = vi.fn();
    const secondary: ConversationToolProvider = {
      name: "groq",
      modelId: "openai/gpt-oss-120b",
      supportsToolCalling: true,
      isConfigured: () => true,
      step: secondaryStep,
    };

    const spec = toolSetToSpecs(registry).filter((t) => t.name === "set_order_constraints");
    let caught: unknown;
    try {
      await runConversationToolLoop({
        providers: [primary, secondary],
        instructions: "Help",
        messages: [{ role: "user", content: "keep budget 400" }],
        tools: spec,
        toolChoice: "auto",
        maxSteps: 2,
        maxToolCalls: 2,
        maxOutputTokens: 100,
        abortSignal: new AbortController().signal,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeDefined();
    expect(executed).toEqual(["set_order_constraints"]);
    expect(secondaryStep).not.toHaveBeenCalled();
  });

  it("stops immediately on abort/timeout and preserves ToolLoopError", async () => {
    const controller = new AbortController();
    controller.abort();
    const provider: ConversationToolProvider = {
      name: "gemini",
      modelId: "gemini-2.5-flash",
      supportsToolCalling: true,
      isConfigured: () => true,
      step: vi.fn(),
    };

    await expect(
      runConversationToolLoop({
        providers: [provider],
        instructions: "Help",
        messages: [{ role: "user", content: "hi" }],
        tools: [],
        toolChoice: "auto",
        maxSteps: 2,
        maxToolCalls: 2,
        maxOutputTokens: 100,
        abortSignal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(ToolLoopError);
  });
});
