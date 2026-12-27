import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readEnvironment } from "../../src/config/env.js";

const mocks = vi.hoisted(() => ({
  connect: vi.fn().mockResolvedValue(undefined),
  close: vi.fn().mockResolvedValue(undefined),
  callTool: vi.fn(),
  findFirstOrThrow: vi.fn(),
  persistAssistantMessage: vi.fn().mockResolvedValue(undefined),
  handlePendingApproval: vi.fn(),
  invalidatePendingPreview: vi.fn().mockResolvedValue(undefined),
  registerPreview: vi.fn(),
}));

vi.mock("../../src/config/prisma.js", () => ({
  prisma: {
    genieConversation: {
      findFirstOrThrow: mocks.findFirstOrThrow,
    },
  },
}));

vi.mock("../../src/genie/mcp-client.js", () => ({
  GenieMcpClient: class {
    connect = mocks.connect;
    close = mocks.close;
    callTool = mocks.callTool;
  },
}));

vi.mock("../../src/genie/conversation.service.js", () => ({
  persistAssistantMessage: mocks.persistAssistantMessage,
}));

vi.mock("../../src/genie/confirmation-controller.js", async () => {
  const actual = await vi.importActual<typeof import("../../src/genie/confirmation-controller.js")>(
    "../../src/genie/confirmation-controller.js",
  );
  return {
    ...actual,
    handlePendingApproval: mocks.handlePendingApproval,
    invalidatePendingPreview: mocks.invalidatePendingPreview,
    registerPreview: mocks.registerPreview,
  };
});

import { runGenieTurn } from "../../src/genie/genie.service.js";

function createMockResponse() {
  const chunks: string[] = [];
  const emitter = new EventEmitter();
  const res = Object.assign(emitter, {
    writableEnded: false,
    write: (chunk: string) => {
      chunks.push(chunk);
      return true;
    },
  }) as unknown as ServerResponse;
  return { res, chunks };
}

describe("GENIE_SIMPLE_AGENT (direct Gemini conversational path)", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ENABLE_GENIE = "true";
    process.env.GENIE_SIMPLE_AGENT = "true";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
    process.env.SARVAM_API_KEY = "test-sarvam-key";
    process.env.GROQ_API_KEY = "test-groq-key";
    mocks.findFirstOrThrow.mockResolvedValue({
      id: "conv-1",
      userId: "user-1",
      pendingApprovalStage: "NONE",
      pendingOrderSnapshot: null,
      messages: [
        {
          id: "m1",
          role: "USER",
          content: "Naku spicy veg dosa kavali",
          createdAt: new Date(),
        },
      ],
    });
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
  });

  it("defaults GENIE_SIMPLE_AGENT to false and parses true", () => {
    expect(readEnvironment({}).genieSimpleAgent).toBe(false);
    expect(readEnvironment({ GENIE_SIMPLE_AGENT: "true" }).genieSimpleAgent).toBe(true);
  });

  it("calls Gemini exclusively with minimal system prompt, history, and tools excluding place_order", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: "Sure! Here are spicy veg dosas nearby." }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 12 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { res, chunks } = createMockResponse();
    await runGenieTurn({
      conversationId: "conv-1",
      clientMessageId: "cm-1",
      message: "Naku spicy veg dosa kavali",
      bearerToken: "tok",
      response: res,
      abortSignal: new AbortController().signal,
      user: {
        id: "user-1",
        city: "Bengaluru",
        dietPreference: "VEG",
        allergens: [],
        defaultBudgetPaise: 60000,
        defaultMaxEtaMinutes: 45,
      } as never,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("generativelanguage.googleapis.com");
    expect(url).not.toContain("sarvam");
    expect(url).not.toContain("groq");

    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction.parts[0].text).toBe(
      "You are Twiggy Genie, a helpful food-ordering assistant. Converse naturally with customers and use available tools when necessary. Ground restaurant, menu, price and order information in verified tool results. Respect customer preferences and constraints. When neither a food preference nor a meaningful constraint is given and context cannot resolve it, ask one short question before discovery. If a named item cannot be served, explain that and ask before substituting. " +
        "Understand mixed scripts, transliteration and imperfect spelling directly. Reply in the customer's requested language or mirror their latest conversational language, script and register, including Hindi, Hinglish, Telugu and Telugu-English. UI actions do not change language. " +
        "A language switch alone continues the task. Resolve references by displayed order. Retain quantities, diet, exclusions and limits unless explicitly corrected. Distinguish exclusions and negated changes from positive requests. For an explicit lasting preference or allergy, call update_my_preferences now to propose the change. Only the approval control saves it. Never promise memory, claim a save or guarantee ingredients in a text reply. For temporary requests use task filters instead. Never treat chat as authorization or claim a proposed change happened. Direct checkout to the preview control. Declining a preview leaves the cart and existing orders unchanged. Use order_history then reorder_items to repeat a delivery. For cheaper or milder alternatives inspect current menu or search, present choices without adding.",
    );
    const toolNames = body.tools[0].functionDeclarations.map((t: { name: string }) => t.name);
    expect(toolNames).toContain("search_restaurants");
    expect(toolNames).not.toContain("place_order");

    const sseText = chunks.join("");
    expect(sseText).toContain("Sure! Here are spicy veg dosas nearby.");
    expect(sseText).toContain('"model":"gemini-2.5-flash"');
  });

  it("reports Gemini 429 failure directly without silently switching to Sarvam or Groq", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Quota exceeded" } }), {
        status: 429,
        headers: { "content-type": "application/json" },
      }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { res, chunks } = createMockResponse();
    await runGenieTurn({
      conversationId: "conv-1",
      clientMessageId: "cm-2",
      message: "Naku spicy veg dosa kavali",
      bearerToken: "tok",
      response: res,
      abortSignal: new AbortController().signal,
      user: {
        id: "user-1",
        city: "Bengaluru",
        dietPreference: "VEG",
        allergens: [],
        defaultBudgetPaise: 60000,
        defaultMaxEtaMinutes: 45,
      } as never,
    });

    // Only Gemini was called (bounded retry on 429); zero calls to Sarvam or Groq
    expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    for (const [url] of fetchSpy.mock.calls) {
      expect(String(url)).toContain("generativelanguage.googleapis.com");
    }

    const sseText = chunks.join("");
    expect(sseText).toContain('"code":"GENIE_RATE_LIMITED"');
    expect(sseText).toContain("The AI provider is rate-limited. Please try again shortly.");
  });

  it("preserves deterministic checkout approval without calling LLM on pure approval", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const previewVersion = "00000000-0000-4000-8000-000000000002";
    mocks.findFirstOrThrow.mockResolvedValueOnce({
      messages: [], pendingApprovalStage: "NORMAL", pendingOrderSnapshot: { previewVersion },
    });
    mocks.handlePendingApproval.mockResolvedValue({
      kind: "placed",
      order: { id: "00000000-0000-0000-0000-000000000001", status: "PLACED" },
    });

    const { res, chunks } = createMockResponse();
    await runGenieTurn({
      conversationId: "conv-1",
      clientMessageId: "cm-3",
      message: "confirm",
      previewVersion,
      bearerToken: "tok",
      response: res,
      abortSignal: new AbortController().signal,
      user: {
        id: "user-1",
        city: "Bengaluru",
        dietPreference: "VEG",
        allergens: [],
        defaultBudgetPaise: 60000,
        defaultMaxEtaMinutes: 45,
      } as never,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.handlePendingApproval).toHaveBeenCalledTimes(1);
    expect(chunks.join("")).toContain("Your order has been placed.");
  });
});
