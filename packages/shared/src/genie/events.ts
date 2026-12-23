import { z } from "zod";

export const genieEventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("message_start"), id: z.string(), data: z.object({ conversationId: z.string() }) }),
  z.object({ event: z.literal("text_delta"), id: z.string(), data: z.object({ delta: z.string() }) }),
  z.object({ event: z.literal("tool_call"), id: z.string(), data: z.object({ toolName: z.string(), toolCallId: z.string() }) }),
  z.object({ event: z.literal("tool_result"), id: z.string(), data: z.object({ toolName: z.string(), toolCallId: z.string(), success: z.boolean() }) }),
  z.object({ event: z.literal("cart_updated"), id: z.string(), data: z.object({ cart: z.record(z.unknown()) }) }),
  z.object({ event: z.literal("order_preview"), id: z.string(), data: z.object({ preview: z.record(z.unknown()) }) }),
  z.object({ event: z.literal("confirmation_required"), id: z.string(), data: z.object({ previewVersion: z.string(), stage: z.enum(["NORMAL", "HIGH_VALUE_FINAL"]) }) }),
  z.object({ event: z.literal("high_value_confirmation_required"), id: z.string(), data: z.object({ previewVersion: z.string() }) }),
  z.object({ event: z.literal("order_placed"), id: z.string(), data: z.object({ order: z.record(z.unknown()) }) }),
  z.object({ event: z.literal("error"), id: z.string(), data: z.object({ code: z.string(), message: z.string() }) }),
  z.object({ event: z.literal("usage"), id: z.string(), data: z.object({ model: z.string(), inputTokens: z.number().optional(), outputTokens: z.number().optional(), totalTokens: z.number().optional(), toolCalls: z.number(), latencyMs: z.number() }) }),
  z.object({ event: z.literal("message_end"), id: z.string(), data: z.object({ messageId: z.string() }) })
]);
