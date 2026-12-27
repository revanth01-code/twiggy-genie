import { z } from "zod";

export const selectionSchema=z.object({source:z.string().min(1).max(128),dishId:z.string().regex(/^D\d{4}$/)}).strict();
export const candidateSchema=z.object({
 id:selectionSchema.shape.dishId,name:z.string(),restaurantId:z.string().regex(/^R\d{3}$/),restaurantName:z.string(),
 pricePaise:z.number().int().positive(),estimatedEtaMinutes:z.number().nonnegative()
});
export const pendingSlotSchema=z.enum(["budget","eta","servings"]);
export const recommendationsSchema=z.object({
 pending:pendingSlotSchema.optional(),
 servings:z.number().int().min(1).max(20).optional(),
 source:selectionSchema.shape.source,items:z.array(candidateSchema).max(12),
 filters:z.object({match:z.enum(["dish","restaurant"]).optional(),query:z.string().optional(),cuisine:z.string().optional(),restaurant_id:z.string().optional(),sort:z.enum(["distance","price","rating"]).optional()}),
 constraints:z.record(z.unknown())
});
export type Recommendations=z.infer<typeof recommendationsSchema>;
// Expose only the public approval handle and customer-visible change details.
// Older clients may have saved a proposal with only the handle and expiry.
export const publicActionSchema = z.object({
  actionId: z.string().uuid(),
  expiresAt: z.number(),
  name: z.enum(["add_to_cart","update_cart","set_order_constraints","cancel_order","update_my_preferences","reset_my_preferences"]).optional(),
  args: z.object({
    dish_id: selectionSchema.shape.dishId.optional(),
    old_dish_id: selectionSchema.shape.dishId.optional(),
    new_dish_id: selectionSchema.shape.dishId.optional(),
    quantity: z.number().int().min(1).max(20).optional(),
    operation: z.enum(["swap","remove","set_quantity","clear"]).optional(),
    max_total: z.number().positive().optional()
  }).optional()
});
export const genieEventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("action_proposed"), id: z.string(), data: publicActionSchema }),
  z.object({event:z.literal("recommendations"),id:z.string(),data:recommendationsSchema}),
  z.object({ event: z.literal("message_start"), id: z.string(), data: z.object({ conversationId: z.string() }) }),
  z.object({ event: z.literal("text_delta"), id: z.string(), data: z.object({ delta: z.string() }) }),
  z.object({ event: z.literal("tool_call"), id: z.string(), data: z.object({ toolName: z.string(), toolCallId: z.string(), arguments: z.record(z.unknown()).optional() }) }),
  z.object({ event: z.literal("tool_result"), id: z.string(), data: z.object({ toolName: z.string(), toolCallId: z.string(), success: z.boolean(), elapsedMs: z.number().optional(), resultIds: z.array(z.string()).optional(), total: z.number().optional() }) }),
  z.object({ event: z.literal("cart_updated"), id: z.string(), data: z.object({ cart: z.record(z.unknown()) }) }),
  z.object({ event: z.literal("order_preview"), id: z.string(), data: z.object({ preview: z.record(z.unknown()) }) }),
  z.object({ event: z.literal("confirmation_required"), id: z.string(), data: z.object({ previewVersion: z.string(), stage: z.enum(["NORMAL", "HIGH_VALUE_FINAL"]) }) }),
  z.object({ event: z.literal("high_value_confirmation_required"), id: z.string(), data: z.object({ previewVersion: z.string() }) }),
  z.object({ event: z.literal("order_placed"), id: z.string(), data: z.object({ order: z.record(z.unknown()) }) }),
  z.object({ event: z.literal("order_tracked"), id: z.string(), data: z.object({ order: z.record(z.unknown()) }) }),
  z.object({ event: z.literal("error"), id: z.string(), data: z.object({ code: z.string(), message: z.string(), retryableRead: z.boolean().optional(), providerStatus: z.number().optional(), quota: z.string().optional(), category:z.string().optional() }) }),
  z.object({ event: z.literal("usage"), id: z.string(), data: z.object({ model: z.string(), inferenceRequests:z.number().optional(),
    thoughtTokens:z.number().optional(),cachedTokens:z.number().optional(),
    timing:z.record(z.number()).optional(),
    attempts:z.array(z.object({step:z.number(),attempt:z.number(),queueMs:z.number(),providerMs:z.number(),retryMs:z.number(),bytes:z.number().optional(),category:z.string().optional(),status:z.number().optional()})).optional(), inputTokens: z.number().optional(), outputTokens: z.number().optional(), totalTokens: z.number().optional(), toolCalls: z.number(), latencyMs: z.number() }) }),
  z.object({ event: z.literal("message_end"), id: z.string(), data: z.object({ messageId: z.string() }) })
]);

export function isPureApproval(message: string): boolean {
  const normalized = message.trim().toLowerCase().replace(/[.!।]+$/, "");
  if (
    ![
      "yes, place the order",
      "yes place the order",
      "yes",
      "y",
      "confirm",
      "place the order",
      "place order",
      "go ahead",
      "approve",
      "order confirm kar do",
      "ऑर्डर कन्फर्म कर दो",
      "haan order confirm kar do",
      "అవును ఆర్డర్ కన్ఫర్మ్ చేయి",
      "sare order confirm cheyyi",
      "ok yes confirm cheyyi",
      "ஆமாம் ஆர்டர் கன்ஃபர்ம் பண்ணு",
      "ಹೌದು ಆರ್ಡರ್ ಕನ್ಫರ್ಮ್ ಮಾಡು",
      "അതെ ഓർഡർ കൺഫേം ചെയ്യൂ",
    ].includes(normalized)
  ) {
    return false;
  }
  return true;
}
