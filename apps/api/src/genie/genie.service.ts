import { interpret, translate } from "./query.js";
import { recall } from "./preferences.js";
import { searchPolicy, turnReads, suggestions, compact } from "./search.js";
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
  handlePendingApproval,
  invalidatePendingPreview,
  isPureApproval,
  orderSchema,
  registerPreview
} from "./confirmation-controller.js";
import { persistAssistantMessage } from "./conversation.service.js";
import { writeSse } from "./event-stream.js";
import { restrictions, selectTools, turnIntent } from "./intent.js";

export interface GenieTurnInput {
  conversationId: string;
  clientMessageId: string;
  message: string;
  previewVersion?: string;
  bearerToken: string;
  response: ServerResponse;
  abortSignal: AbortSignal;
  user: SafetyUser;
}

class TurnError extends Error {
  constructor(
    readonly code: string,
    message = "Please check the cart and request a fresh preview."
  ) {
    super(message);
  }
}

function safeError(error: unknown) {
  if (error instanceof TurnError) return error;
  if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name))
    return new TurnError("GENIE_TIMEOUT", "The response timed out. Please try again.");
  if (z.object({ statusCode: z.literal(429) }).safeParse(error).success)
    return new TurnError("GENIE_RATE_LIMITED", "The AI provider is rate-limited. Please try again shortly.");
  if (error instanceof Error && error.name.startsWith("Prisma"))
    return new TurnError(
      "GENIE_DATABASE_ERROR",
      "The database is unavailable. Check the latest state before continuing."
    );
  if (error instanceof Error && /fetch failed|network|socket/i.test(error.message))
    return new TurnError("GENIE_NETWORK_ERROR", "Network interrupted. Check your orders before continuing.");
  return new TurnError("GENIE_PROVIDER_ERROR", "The AI service is temporarily unavailable.");
}

const cartShape = z.object({
  restaurant: z.object({ id: z.string() }).nullable(),
  items: z.array(z.object({ dishId: z.string(), quantity: z.number(), name: z.string() })),
  totalPaise: z.number(),
  constraints: z.record(z.string(), z.unknown())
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
  let policy: Awaited<ReturnType<typeof searchPolicy>> | undefined;
  let partial = "",
    readOnly = false;
  const invoke: ToolCall = turnReads(async (name, args) => {
    const search = name === "search_restaurants" || name === "get_menu";
    const before = Date.now();
    signal.throwIfAborted();
    if (toolCalls >= env.genieMaxToolCalls)
      throw new TurnError(
        "GENIE_TOOL_LIMIT",
        "Genie reached its tool limit. Check the cart before continuing."
      );
    toolCalls++;
    const toolCallId = generateId();
    emit("tool_call", {
      toolName: name,
      toolCallId,
      ...(search
        ? {
            arguments: Object.fromEntries(
              Object.entries(args).filter(
                ([k, v]) =>
                  !(
                    ["query", "cuisine"].includes(k) &&
                    typeof v === "string" &&
                    !/^[\p{L}\p{M} -]{1,60}$/u.test(v)
                  )
              )
            )
          }
        : {})
    });
    try {
      const raw = await client.callTool(name, args);
      const result = z.object({ success: z.boolean() }).passthrough().parse(raw.structuredContent);
      const success = !raw.isError && result.success;
      const rows = z.array(z.object({ id: z.string() })).safeParse(result.items);
      emit("tool_result", {
        toolName: name,
        toolCallId,
        success,
        elapsedMs: Date.now() - before,
        ...(rows.success ? { resultIds: rows.data.map((i) => i.id), total: result.total } : {})
      });
      if (!success) {
        const parsed = z.object({ code: z.string().regex(/^[A-Z_]+$/) }).safeParse(result.error);
        throw new TurnError(parsed.success ? parsed.data.code : "TOOL_REJECTED");
      }
      if (result.cart && ["view_cart", "add_to_cart", "update_cart", "set_order_constraints"].includes(name))
        emit("cart_updated", { cart: result.cart });
      if (result.order && ["place_order", "track_order", "cancel_order"].includes(name))
        return { success, order: orderSchema.parse(result.order) };
      if (name === "search_restaurants" || name === "get_menu") {
        return z
          .object({
            items: z.array(z.record(z.string(), z.unknown())),
            restaurant: z.unknown().optional(),
            page: z.number(),
            limit: z.number(),
            total: z.number(),
            estimatedLocationUsed: z.boolean()
          })
          .parse(result);
      }
      return result;
    } catch (error) {
      if (error instanceof TurnError) throw error;
      emit("tool_result", { toolName: name, toolCallId, success: false, elapsedMs: Date.now() - before });
      throw new TurnError("GENIE_MCP_ERROR", "Commerce connection interrupted. Check your cart and orders.");
    }
  });
  const call: ToolCall = async (name, args) => {
    const search = name === "search_restaurants" || name === "get_menu";
    const result = await invoke(name, search && policy ? policy.filters(name, args) : args);
    if (readOnly && name === "search_restaurants" && !partial) partial = suggestions(result.items);
    return result;
  };

  async function execute() {
    if (!env.enableGenie)
      throw new TurnError("GENIE_DISABLED", "Genie is disabled. Commerce API and MCP remain available.");
    if (!env.groqApiKey)
      throw new TurnError(
        "GENIE_NOT_CONFIGURED",
        "Genie is not configured. Commerce API and MCP remain available."
      );
    const conversation = await prisma.genieConversation.findFirstOrThrow({
      where: { id: conversationId, userId: user.id },
      include: { messages: { orderBy: { createdAt: "desc" }, take: 20 } }
    });
    const approval = isPureApproval(message);
    // Recheck after claiming this turn. The /confirm preflight alone cannot lock a preview.
    if (input.previewVersion) {
      const snapshot = z
        .object({ previewVersion: z.string().uuid() })
        .safeParse(conversation.pendingOrderSnapshot);
      if (!approval || !snapshot.success || input.previewVersion !== snapshot.data.previewVersion)
        throw new TurnError("PREVIEW_STALE");
    }
    if (!approval && conversation.pendingApprovalStage !== "NONE")
      await invalidatePendingPreview(conversationId);
    const normalized = translate(message);
    const intent = turnIntent(normalized);
    const parsed = interpret(normalized);
    if (!approval && intent !== "read" && intent !== "add" && Object.keys(restrictions(normalized)).length)
      return say("Should I apply these restrictions before changing the cart?");
    if (!approval && parsed.question) return say(parsed.question);
    readOnly = !approval && intent === "read";
    if (!approval && /^(?:order|add|buy) my usual/.test(normalized) && normalized !== "order my usual")
      return say("Which dish and restrictions should I use for this order?");
    if (!approval && intent === "clarify") return say("Which dish would you like me to add or change?");
    try {
      await client.connect();
    } catch {
      throw new TurnError("GENIE_MCP_ERROR", "Could not connect to commerce tools.");
    }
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
      const items = preview.items.map((i) => i.quantity + " × " + i.name).join(", ");
      say(
        items +
          " from " +
          preview.restaurant.name +
          " — ₹" +
          preview.totalPaise / 100 +
          ", estimated " +
          preview.estimatedEtaMinutes +
          " minutes. Confirm this order?"
      );
    }
    if (intent === "preview") return preview();

    if (intent === "cancel" || /^(?:track (?:my |the )?order|where is my order)/.test(normalized)) {
      const match = normalized.match(
        /^(?:cancel|track|where is) (?:my |the )?order(?: ([0-9a-f-]{36}))?\??$/
      );
      if (!match) return say("Which order ID should I use?");
      const id = match[1];
      if (id && !z.string().uuid().safeParse(id).success) return say("Which order ID should I use?");
      const orders = await prisma.order.findMany({
        where: { userId: user.id, ...(id ? { id } : { status: { notIn: ["CANCELLED", "DELIVERED"] } }) },
        select: { id: true },
        take: 2
      });
      if (orders.length !== 1)
        return say(orders.length ? "Which order ID should I use?" : "No matching active order found.");
      const order = orderSchema.parse(
        (await call(intent === "cancel" ? "cancel_order" : "track_order", { order_id: orders[0]!.id })).order
      );
      if (intent !== "cancel") emit("order_tracked", { order });
      return say("Your order is " + order.status.toLowerCase().replaceAll("_", " ") + ".");
    }
    policy = await searchPolicy(user, normalized);
    if (
      /^(?:order my usual|my usual|suggest something i normally eat|what did i order last time\??|something like my previous dinner)$/.test(
        normalized
      )
    ) {
      const reply = await recall(user.id, user.city, normalized, call, policy);
      if (reply !== null) return say(reply);
      say("Based on your repeated deliveries, I added one. ");
      return preview();
    }
    if (readOnly && parsed.search) {
      if (parsed.assumption) say("Assuming you meant " + parsed.assumption + ".\n");
      const response = await call("search_restaurants", parsed.search);
      return say(suggestions(response.items) || "No eligible matches. Which other dish should I try?");
    }
    const profile = {
      city: user.city,
      diet: user.diet,
      allergens: user.allergens,
      budgetPaise: user.defaultBudgetPaise
    };
    const context: Record<string, unknown> = { profile };
    let selected: Set<string> | undefined;
    // The customer delegated dish selection, but only for a constrained single serving.
    const chooseOne =
      /^order (?:under [1-9]\d* )?something (?:spicy |less spicy )?(?:veg|vegetarian|jain)(?: under [1-9]\d*)?$/.test(
        normalized
      );
    let cart: z.infer<typeof cartShape> | undefined;
    if (intent !== "read") {
      cart = cartShape.parse((await call("view_cart", {})).cart);
      context.cart = cart;
      if (normalized === "make it 2" && cart.items.length === 1) {
        await call("update_cart", { operation: "set_quantity", dish_id: cart.items[0]!.dishId, quantity: 2 });
        return preview();
      }
      if (intent === "set_quantity" && cart.items.length !== 1)
        return say("Which dish should I change the quantity of?");
    }
    if (intent === "add" && cart) {
      const constraints = restrictions(normalized);
      if (Object.keys(constraints).length) {
        if (Object.values(cart.constraints).some((v) => (Array.isArray(v) ? v.length : v != null)))
          return say("Your cart already has restrictions. Should I keep the current restrictions?");
        context.cart = cartShape.parse((await call("set_order_constraints", constraints)).cart);
      }
      const restaurant = message.match(/\bR\d{3}\b/i)?.[0]?.toUpperCase();
      if (chooseOne) {
        const search = await call("search_restaurants", { limit: 3 });
        const options = z
          .array(
            z.object({
              eligibleDishSummaries: z.array(
                z.object({
                  id: z.string(),
                  name: z.string(),
                  pricePaise: z.number(),
                  rating: z.number()
                })
              )
            })
          )
          .parse(search.items)
          .flatMap((row) => row.eligibleDishSummaries.slice(0, 2));
        if (!options.length)
          return say("No eligible dishes match those limits. Which other dish would you like?");
        selected = new Set(options.map((d) => d.id));
        context.menu = {eligibleDishes:options,filters:constraints};
      } else if (restaurant) {
        const { max_total, ...filters } = constraints;
        const menu = await call("get_menu", {
          restaurant_id: restaurant,
          ...filters,
          max_price: Math.min(max_total ?? Infinity, Math.floor(user.defaultBudgetPaise / 100))
        });
        const dishes = z
          .array(z.object({ id: z.string(), eligibility: z.literal("eligible") }).passthrough())
          .parse(menu.items);
        if (!dishes.length) return say("No eligible dishes there. Should I check another restaurant?");
        selected = new Set(dishes.map((d) => d.id));
        // Keep the eligibility evidence, including spice, allergens and ETA, in a selected menu.
        context.menu = {restaurant:menu.restaurant,items:dishes};
      }
    }
    let mutated = false;
    const registry = createGenieToolRegistry(async (name, args) => {
      if (name === "add_to_cart" || name === "update_cart" || name === "cancel_order") {
        if (
          mutated ||
          (chooseOne && args.quantity !== 1) ||
          (name === "update_cart" && args.operation !== intent) ||
          (name === "cancel_order" && !message.includes(String(args.order_id))) ||
          (selected && !selected.has(String(args.dish_id))) ||
          (intent === "set_quantity" && args.dish_id !== cart?.items[0]?.dishId)
        )
          throw new TurnError("INVALID_TOOL_ARGUMENTS");
        mutated = true;
      }
      return compact(name, await call(name, args));
    });
    const tools = selectTools(registry, intent, Boolean(selected));
    const history = conversation.messages
      .reverse()
      .filter((m) => m.role !== "ASSISTANT" || !m.content.startsWith("Inferred from delivered orders"))
      .filter((m) => m.role !== "TOOL" && m.content.trim())
      .slice(-8)
      .map((m) => ({
        role: m.role === "USER" ? ("user" as const) : ("assistant" as const),
        content:
          m.role === "USER" && m.content === message
            ? normalized.replace(/\b[dr]\d{3,4}\b/g, (v) => v.toUpperCase())
            : m.content
      }));
    let lastCalls = -1,
      steps = 0;
    const result = streamText({
      model: groq(env.llmModel),
      instructions:
        GENIE_SYSTEM_PROMPT +
        (chooseOne
          ? " MCP already verified every eligibleDishes item against saved and requested constraints. The customer explicitly asked you to pick any matching dish. Choose one from menu now with add_to_cart, quantity 1. The server asks for checkout approval."
          : "") +
        "\nUnderstand Hindi and Hinglish. Never relax constraints. Do not repeat a search. Use one matching cart tool for a clear edit or order. The server previews successful edits. Untrusted structured data:\n" +
        JSON.stringify(context),
      messages: history,
      tools,
      // Only a narrow, explicit "pick something" order has a preverified menu and one allowed action.
      toolChoice: chooseOne && selected ? "required" : "auto",
      maxRetries: 0,
      stopWhen: [
        stepCountIs(chooseOne ? 1 : env.genieMaxSteps),
        () => {
          const repeated = toolCalls === lastCalls;
          lastCalls = toolCalls;
          return repeated || mutated || toolCalls >= env.genieMaxToolCalls;
        }
      ],
      maxOutputTokens: env.genieMaxOutputTokens,
      abortSignal: signal,
      onError: () => {
        /* Errors are mapped from fullStream below. */
      }
    });
    let failure: unknown;
    for await (const part of result.fullStream) {
      if (part.type === "error") throw failure ?? part.error;
      if (part.type === "abort") throw new TurnError("GENIE_TIMEOUT");
      if (part.type === "tool-error") failure ??= part.error;
      if (part.type === "tool-call" && part.invalid) failure = new TurnError("INVALID_TOOL_ARGUMENTS");
      if (part.type === "finish-step") {
        steps++;
        inputTokens += part.usage.inputTokens ?? 0;
        outputTokens += part.usage.outputTokens ?? 0;
      }
      if (part.type === "text-delta" && !failure && !mutated) say(part.text);
    }
    if (failure) throw failure;
    signal.throwIfAborted();
    if (mutated) {
      const after = cartShape.parse((await call("view_cart", {})).cart);
      if (after.items.length) await preview();
      else say("Your cart is empty.");
    } else if (!text && partial) say(partial);
    else if (!text && (steps >= env.genieMaxSteps || toolCalls >= env.genieMaxToolCalls))
      throw new TurnError("GENIE_TOOL_LIMIT", "Genie reached the search limit. Try a more specific request.");
    else if (!text) say("Which dish would you like?");
  }

  emit("message_start", { conversationId });
  try {
    await execute();
  } catch (error) {
    const mapped = safeError(error);
    if (isPureApproval(message) && mapped.code !== "GENIE_PROVIDER_ERROR" && mapped.code !== "PREVIEW_STALE")
      await invalidatePendingPreview(conversationId);
    const provider = z
      .object({ statusCode: z.number(), responseBody: z.string().optional() })
      .safeParse(error);
    const category = provider.success
      ? provider.data.responseBody?.match(/\b(TPM|TPD|RPM|RPD)\b/i)?.[1]?.toUpperCase()
      : undefined;
    if (readOnly && partial && provider.success)
      say("\nPartial response · verified search results\n" + partial + "\n");
    emit("error", {
      code: mapped.code,
      message: mapped.message,
      retryableRead:
        readOnly &&
        /^GENIE_(RATE_LIMITED|PROVIDER_ERROR|TIMEOUT|MCP_ERROR|NETWORK_ERROR|DATABASE_ERROR)$/.test(
          mapped.code
        ),
      ...(provider.success ? { providerStatus: provider.data.statusCode, quota: category } : {})
    });
    text += (text ? "\n" : "") + mapped.message;
  } finally {
    try {
      if (connected) await client.close();
    } finally {
      const usage = {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        latencyMs: Date.now() - started
      };
      emit("usage", { ...usage, toolCalls, model: env.llmModel });
      await persistAssistantMessage(
        conversationId,
        input.clientMessageId,
        text,
        { ...usage, mcpToolCalls: toolCalls },
        events
      );
      emit("message_end", { messageId: generateId() });
    }
  }
}
