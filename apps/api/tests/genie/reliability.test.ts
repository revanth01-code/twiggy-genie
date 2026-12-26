import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../src/config/prisma.js";
import { persistAssistantMessage } from "../../src/genie/conversation.service.js";
import { localizeMessage, mapSemanticFrameToRoute } from "../../src/genie/multilingual.js";
import { interpret } from "../../src/genie/query.js";
import type { Recommendations } from "@twiggy/shared";

describe("Phase 9.9E Conversation Reliability, Cart Routing & Context", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retries transient P1017 DB connection errors in persistAssistantMessage", async () => {
    const txSpy = vi
      .spyOn(prisma, "$transaction")
      .mockRejectedValueOnce(Object.assign(new Error("Server has closed the connection."), { code: "P1017" }))
      .mockResolvedValueOnce([{}, {}]);

    await expect(
      persistAssistantMessage(
        "conv-1",
        "msg-1",
        "Here are veg dishes.",
        { inputTokens: 100, outputTokens: 20, totalTokens: 120, mcpToolCalls: 1, latencyMs: 500 },
        [],
      ),
    ).resolves.toBeUndefined();

    expect(txSpy).toHaveBeenCalledTimes(2);
  });

  it("clears activeTurnId when persistAssistantMessage fails permanently so next turn is not stuck in CONCURRENT_TURN", async () => {
    vi.spyOn(prisma, "$transaction").mockRejectedValue(new Error("fatal write error"));
    const unlockSpy = vi
      .spyOn(prisma.genieConversation, "updateMany")
      .mockResolvedValue({ count: 1 });

    await expect(
      persistAssistantMessage(
        "conv-2",
        "msg-2",
        "Response text",
        { mcpToolCalls: 0, latencyMs: 100 },
        [],
      ),
    ).rejects.toThrow("fatal write error");

    expect(unlockSpy).toHaveBeenCalledWith({
      where: { id: "conv-2", activeTurnId: "msg-2" },
      data: { activeTurnId: null, turnStartedAt: null },
    });
  });

  it("routes View my cart / Show my cart to view_cart instead of preview_order and localizes empty cart", () => {
    expect(interpret("View my cart").route).toBe("view_cart");
    expect(interpret("Show my cart").route).toBe("view_cart");

    const semanticPreviewOverride = mapSemanticFrameToRoute(
      {
        intent: "preview",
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
      },
      "View my cart",
      "en",
    );
    expect(semanticPreviewOverride.route).toBe("view_cart");

    const teluguCart = mapSemanticFrameToRoute(
      {
        intent: "read",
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
      },
      "Naa cart chupinchu",
      "te-Latn",
    );
    expect(teluguCart.route).toBe("view_cart");
    expect(localizeMessage("en", "cart_empty")).toContain("empty");
    expect(localizeMessage("hi-Latn", "cart_empty")).toContain("khali");
    expect(localizeMessage("te-Latn", "cart_empty")).toContain("khali");
  });

  it("preserves multi-turn context across spicy food, second one, make it two, same budget, remove first, show cart", () => {
    const previous: Recommendations = {
      source: "search:1",
      filters: { query: "spicy" },
      constraints: { max_total: 500, min_spice_level: 3 },
      items: [
        {
          id: "D0001",
          name: "Spicy Paneer",
          restaurantId: "R001",
          restaurantName: "Spice Hub",
          pricePaise: 25000,
          estimatedEtaMinutes: 25,
        },
        {
          id: "D0002",
          name: "Chilli Mushroom",
          restaurantId: "R001",
          restaurantName: "Spice Hub",
          pricePaise: 22000,
          estimatedEtaMinutes: 25,
        },
      ],
    };

    const t1 = interpret("Show spicy food");
    expect(t1.route).toBe("search");
    expect(t1.constraints.min_spice_level).toBeGreaterThanOrEqual(3);

    const t2 = interpret("The second one", previous);
    expect(t2.route).toBe("select");
    expect(t2.dishId).toBe("D0002");

    const t3 = interpret("Make it two", previous);
    expect(t3.route).toBe("edit");
    expect(t3.quantity).toBe(2);

    const t4 = interpret("Same budget", previous);
    expect(t4.route).not.toBe("clarify");
    expect(t4.constraints.max_total).toBe(500);

    const t5 = interpret("Remove the first one", previous);
    expect(t5.intent).toBe("remove");

    const t6 = interpret("Show my cart", previous);
    expect(t6.route).toBe("view_cart");
  });
});
