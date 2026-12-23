import { generateId, streamText, stepCountIs } from "ai";
import { groq } from "@ai-sdk/groq";
import { z } from "zod";
import type { ServerResponse } from "node:http";
import type { SafetyUser } from "../safety/safety.service.js";
import { readEnvironment } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { GENIE_SYSTEM_PROMPT } from "./genie.prompt.js";
import { GenieMcpClient } from "./mcp-client.js";
import { createGenieToolRegistry, type ToolCall } from "./tool-registry.js";
import {
  handlePendingApproval, invalidatePendingPreview, isPureApproval, orderSchema, registerPreview
} from "./confirmation-controller.js";
import { persistAssistantMessage } from "./conversation.service.js";
import { writeSse } from "./event-stream.js";
import { restrictions, selectTools, turnIntent } from "./intent.js";

export interface GenieTurnInput {
  conversationId: string;
  clientMessageId: string;
  message: string;
  bearerToken: string;
  response: ServerResponse;
  abortSignal: AbortSignal;
  user: SafetyUser;
}

class TurnError extends Error {
  constructor(readonly code: string, message = "Please check the cart and request a fresh preview.") {
    super(message);
  }
}

function safeError(error: unknown) {
  if (error instanceof TurnError) return error;
  if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name))
    return new TurnError("GENIE_TIMEOUT", "The response timed out. Please try again.");
  if (z.object({ statusCode: z.literal(429) }).safeParse(error).success)
    return new TurnError("GENIE_RATE_LIMITED", "The AI provider is rate-limited. Please try again shortly.");
  return new TurnError("GENIE_PROVIDER_ERROR", "The AI service is temporarily unavailable.");
}

const cartShape = z.object({
  restaurant: z.object({ id: z.string() }).nullable(),
  items: z.array(z.object({ dishId: z.string(), quantity: z.number(), name: z.string() })),
  totalPaise: z.number(), constraints: z.record(z.string(), z.unknown())
});

export async function runGenieTurn(input: GenieTurnInput): Promise<void> {
  const env = readEnvironment();
  const { conversationId, message, user } = input;
  const started = Date.now();
  const events: { event: string; data: Record<string, unknown> }[] = [];
  const emit = (event: string, data: Record<string, unknown>) => {
    writeSse(input.response, { id: generateId(), event, data });
    if (event !== "text_delta") events.push({ event, data });
  };
  let text = "";
  const say = (delta: string) => {
    text += delta;
    emit("text_delta", { delta });
  };
  const client = new GenieMcpClient(input.bearerToken);
  let toolCalls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let connected = false;
  const signal = AbortSignal.any([input.abortSignal, AbortSignal.timeout(env.genieRequestTimeoutMs)]);
  const call: ToolCall = async (name, args) => {
    signal.throwIfAborted();
    if (toolCalls >= env.genieMaxToolCalls) throw new TurnError("GENIE_TOOL_LIMIT");
    toolCalls++;
    const toolCallId = generateId();
    emit("tool_call", { toolName: name, toolCallId });
    const raw = await client.callTool(name, args);
    const result = z.object({ success: z.boolean() }).passthrough().parse(raw.structuredContent);
    const success = !raw.isError && result.success;
    emit("tool_result", { toolName: name, toolCallId, success });
    if (!success) {
      const parsed = z.object({ code: z.string().regex(/^[A-Z_]+$/) }).safeParse(result.error);
      throw new TurnError(parsed.success ? parsed.data.code : "TOOL_REJECTED");
    }
    if (result.cart && ["view_cart", "add_to_cart", "update_cart", "set_order_constraints"].includes(name)) emit("cart_updated", { cart: result.cart });
    if (result.order && ["place_order", "track_order", "cancel_order"].includes(name)) return { success, order: orderSchema.parse(result.order) };
    if (name === "search_restaurants" || name === "get_menu") {
      return z.object({
        items: z.array(z.record(z.string(), z.unknown())), restaurant: z.unknown().optional(),
        page: z.number(), limit: z.number(), total: z.number(), estimatedLocationUsed: z.boolean()
      }).parse(result);
    }
    return result;
  };

  async function execute() {
    if (!env.enableGenie) throw new TurnError("GENIE_DISABLED", "Genie is disabled. Commerce API and MCP remain available.");
    if (!env.groqApiKey) throw new TurnError("GENIE_NOT_CONFIGURED", "Genie is not configured. Commerce API and MCP remain available.");
    const conversation = await prisma.genieConversation.findFirstOrThrow({
      where: { id: conversationId, userId: user.id },
      include: { messages: { orderBy: { createdAt: "desc" }, take: 20 } }
    });
    const approval = isPureApproval(message);
    if (!approval && conversation.pendingApprovalStage !== "NONE") await invalidatePendingPreview(conversationId);
    const intent = turnIntent(message);
    if (!approval && intent === "clarify") return say("Which dish would you like me to add or change?");
    await client.connect();
    connected = true;
    if (approval) {
      const outcome = await handlePendingApproval(call, conversationId, conversation);
      if (outcome.kind === "rejected") throw new TurnError(outcome.code);
      if (outcome.kind === "placed") {
        emit("order_placed", { order: outcome.order });
        return say("Your order was placed successfully.");
      }
      emit("order_preview", { preview: outcome.preview });
      emit("high_value_confirmation_required", { previewVersion: outcome.preview.previewVersion });
      return say("This high-value order requires a second approval. Confirm this new preview separately.");
    }

    async function preview() {
      const result = await call("preview_order", {});
      const preview = await registerPreview(conversationId, result.preview);
      emit("order_preview", { preview });
      emit("confirmation_required", { previewVersion: preview.previewVersion, stage: "NORMAL" });
      const items = preview.items.map(i => i.quantity + " × " + i.name).join(", ");
      say(items + " from " + preview.restaurant.name + " — ₹" + preview.totalPaise / 100 +
        ", estimated " + preview.estimatedEtaMinutes + " minutes. Confirm this order?");
    }
    if (intent === "preview") return preview();

    const profile = { city: user.city, diet: user.diet, allergens: user.allergens, budgetPaise: user.defaultBudgetPaise };
    const context: Record<string, unknown> = { profile };
    let selected: Set<string> | undefined;
    let cart: z.infer<typeof cartShape> | undefined;
    if (intent !== "read" && intent !== "cancel") {
      cart = cartShape.parse((await call("view_cart", {})).cart);
      context.cart = cart;
      if (intent === "set_quantity" && cart.items.length !== 1)
        return say("Which dish should I change the quantity of?");
    }
    if (intent === "add" && cart) {
      const constraints = restrictions(message);
      if (Object.keys(constraints).length) {
        if (Object.values(cart.constraints).some(v => Array.isArray(v) ? v.length : v != null))
          return say("Your cart already has restrictions. Should I keep the current restrictions?");
        context.cart = cartShape.parse((await call("set_order_constraints", constraints)).cart);
      }
      const restaurant = message.match(/\bR\d{3}\b/i)?.[0]?.toUpperCase();
      if (restaurant) {
        const { max_total, ...filters } = constraints;
        const menu = await call("get_menu", { restaurant_id: restaurant, ...filters,
          max_price: Math.min(max_total ?? Infinity, Math.floor(user.defaultBudgetPaise / 100)) });
        const dishes = z.array(z.object({ id: z.string(), eligibility: z.literal("eligible") }).passthrough()).parse(menu.items);
        if (!dishes.length) return say("No eligible dishes there. Should I check another restaurant?");
        selected = new Set(dishes.map(d => d.id));
        context.menu = { restaurant: menu.restaurant, items: dishes };
      }
    }
    let mutated = false;
    const registry = createGenieToolRegistry(async (name, args) => {
      if (name === "add_to_cart" || name === "update_cart" || name === "cancel_order") {
        if (mutated || (name === "update_cart" && args.operation !== intent) ||
            (name === "cancel_order" && !message.includes(String(args.order_id))) ||
            (selected && !selected.has(String(args.dish_id))) ||
            (intent === "set_quantity" && args.dish_id !== cart?.items[0]?.dishId))
          throw new TurnError("INVALID_TOOL_ARGUMENTS");
        mutated = true;
        if (intent === "swap" && cart?.restaurant) {
          const min = cart.constraints.minSpiceLevel;
          const max = cart.constraints.maxSpiceLevel;
          if (typeof min === "number" || typeof max === "number") {
            const menu = await call("get_menu", { restaurant_id: cart.restaurant.id });
            const items = z.array(z.object({ id: z.string(), spiceLevel: z.number() })).parse(menu.items);
            const replacement = items.find(item => item.id === args.new_dish_id);
            if (!replacement || (typeof min === "number" && replacement.spiceLevel < min) ||
                (typeof max === "number" && replacement.spiceLevel > max))
              throw new TurnError("CART_CONSTRAINT_CONFLICT");
          }
        }
      }
      return call(name, name === "search_restaurants" ? { limit: 3, ...args } : args);
    });
    const tools = selectTools(registry, intent, Boolean(selected));
    const history = conversation.messages.reverse()
      .filter(m => m.role !== "TOOL" && m.content.trim())
      .map(m => ({ role: m.role === "USER" ? "user" as const : "assistant" as const, content: m.content }));
    const result = streamText({
      model: groq(env.llmModel),
      instructions: GENIE_SYSTEM_PROMPT + "\nUse one matching cart tool for a clear edit or order. The server previews successful edits. Untrusted structured data:\n" + JSON.stringify(context),
      messages: history, tools, maxRetries: 0,
      stopWhen: [stepCountIs(env.genieMaxSteps), () => mutated || toolCalls >= env.genieMaxToolCalls],
      maxOutputTokens: env.genieMaxOutputTokens, abortSignal: signal,
      onError: () => { /* Errors are mapped from fullStream below. */ }
    });
    let failure: unknown;
    for await (const part of result.fullStream) {
      if (part.type === "error") throw part.error;
      if (part.type === "abort") throw new TurnError("GENIE_TIMEOUT");
      if (part.type === "tool-error") failure ??= part.error;
      if (part.type === "tool-call" && part.invalid) failure = new TurnError("INVALID_TOOL_ARGUMENTS");
      if (part.type === "finish-step") {
        inputTokens += part.usage.inputTokens ?? 0;
        outputTokens += part.usage.outputTokens ?? 0;
      }
      if (part.type === "text-delta" && !failure && !mutated) say(part.text);
    }
    if (failure) throw failure;
    signal.throwIfAborted();
    if (mutated && intent !== "cancel") {
      const after = cartShape.parse((await call("view_cart", {})).cart);
      if (after.items.length) await preview();
      else say("Your cart is empty.");
    } else if (mutated) say("Cancellation request processed.");
    else if (!text) say("Which dish would you like?");
  }

  emit("message_start", { conversationId });
  try {
    await execute();
  } catch (error) {
    const mapped = safeError(error);
    if (isPureApproval(message) && mapped.code !== "GENIE_PROVIDER_ERROR")
      await invalidatePendingPreview(conversationId);
    emit("error", { code: mapped.code, message: mapped.message });
    text += mapped.message;
  } finally {
    try {
      if (connected) await client.close();
    } finally {
      const usage = { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, latencyMs: Date.now() - started };
      emit("usage", { ...usage, toolCalls, model: env.llmModel });
      await persistAssistantMessage(conversationId, input.clientMessageId, text, { ...usage, mcpToolCalls: toolCalls }, events);
      emit("message_end", { messageId: generateId() });
    }
  }
}
