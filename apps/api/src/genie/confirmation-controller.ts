import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { hashToken } from "../confirmations/confirmation.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { z } from "zod";
import { prisma } from "../config/prisma.js";

export function hashPreviewValue(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export { isPureApproval } from "@twiggy/shared";

const MODIFICATION_CUES = [
  "two", "three", "four", "five", "1", "2", "3", "4", "5",
  "swap", "change", "replace", "remove", "cancel", "budget", "address",
  "diet", "allergen", "quantity", "less spicy", "spicier",
  "but", "only if", "unless", "except", "instead",
  "lekin", "par", "magar", "mat", "nahi", "kar do", "ke andar",
  "kani", "kaani", "vaddu", "kadu", "lopala", "cheyyi",
  "लेकिन", "पर", "मत", "नहीं", "बदल", "मात्रा",
  "కానీ", "వద్దు", "కాదు", "మార్చు",
  "ஆனால்", "வேண்டாம்", "ஆக்கு",
  "ಆದರೆ", "ಬೇಡ", "ಮಾಡಿ",
  "പക്ഷെ", "വേണ്ട", "ആക്കൂ",
];

export function approvalIncludesModification(message: string): boolean {
  const lower = message.trim().toLowerCase();
  return MODIFICATION_CUES.some((cue) => lower.includes(cue));
}

export async function invalidatePendingPreview(conversationId: string): Promise<void> {
  await prisma.genieConversation.update({
    where: { id: conversationId },
    data: {
      pendingApprovalStage: "NONE",
      pendingConfirmationId: null,
      pendingChallengeId: null,
      pendingPreviewHash: null,
      pendingCartVersion: null,
      pendingProfileVersion: null,
      pendingPreviewExpiresAt: null,
      pendingOrderSnapshot: Prisma.DbNull
    }
  });
}

export async function setPendingPreview(
  conversationId: string,
  preview: {
    confirmation_id: string;
    expires_at: string;
    totalPaise: number;
    estimatedEtaMinutes: number;
    cartVersion?: number;
    profileVersion?: number;
  },
  stage: "NORMAL" | "HIGH_VALUE_FINAL" = "NORMAL",
  challengeId: string | null = null
): Promise<string> {
  const snapshot = {
    previewVersion: randomUUID(),

    totalPaise: preview.totalPaise,
    estimatedEtaMinutes: preview.estimatedEtaMinutes
  };
  await prisma.genieConversation.update({
    where: { id: conversationId },
    data: {
      pendingApprovalStage: stage,
      pendingConfirmationId: preview.confirmation_id,
      pendingChallengeId: challengeId,
      pendingPreviewHash: hashPreviewValue(snapshot),
      pendingCartVersion: preview.cartVersion ?? null,
      pendingProfileVersion: preview.profileVersion ?? null,
      pendingPreviewExpiresAt: new Date(preview.expires_at),
      pendingOrderSnapshot: snapshot
    }
  });
  return snapshot.previewVersion;
}

export const previewSchema = z.object({
  confirmation_id: z.string().min(32),
  expires_at: z.string().datetime(),
  totalPaise: z.number().int().positive(),
  estimatedEtaMinutes: z.number(),
  restaurant: z.object({ id: z.string(), name: z.string(), city: z.string() }),
  items: z.array(z.object({
    dishId: z.string(), name: z.string(), quantity: z.number(), unitPricePaise: z.number(),
    subtotalPaise: z.number(), allergens: z.array(z.string()), vegType: z.string(), jainFriendly: z.boolean()
  })).nonempty(),
  currency: z.literal("INR"),
  requires_additional_confirmation: z.boolean(),
  deliveryAddress: z.string(), deliveryCity: z.string(), estimatedLocationUsed: z.boolean(),
  applicableRestrictions: z.object({
    diet: z.string(), savedAllergens: z.array(z.string()), excludedAllergens: z.array(z.string()),
    effectiveBudgetPaise: z.number(), maxEtaMinutes: z.number().nullable()
  })
});

export async function registerPreview(conversationId: string, raw: unknown, challenge: string | null = null) {
  const parsed = previewSchema.parse(raw);
  const versions = await prisma.orderConfirmation.findUniqueOrThrow({
    where: { tokenHash: hashToken(parsed.confirmation_id) },
    select: { cartVersion: true, profileVersion: true }
  });
  const previewVersion = await setPendingPreview(conversationId, { ...parsed, ...versions },
    challenge ? "HIGH_VALUE_FINAL" : "NORMAL", challenge);
  return { ...previewSchema.omit({ confirmation_id: true }).parse(parsed), previewVersion };
}

export const orderSchema = z.object({
  id: z.string().uuid(), status: z.string(), totalPaise: z.number().int()
});

export async function handlePendingApproval(
  call: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>,
  conversationId: string,
  pending: {
    pendingApprovalStage: string;
    pendingConfirmationId: string | null;
    pendingPreviewExpiresAt: Date | null;
  }
) {
  if (pending.pendingApprovalStage === "NONE" || !pending.pendingConfirmationId)
    return { kind: "rejected", code: "CONFIRMATION_REQUIRED" } as const;
  if (!pending.pendingPreviewExpiresAt || pending.pendingPreviewExpiresAt.getTime() <= Date.now()) {
    await invalidatePendingPreview(conversationId);
    return { kind: "rejected", code: "CONFIRMATION_EXPIRED" } as const;
  }
  const result = await call("place_order", { confirmation_id: pending.pendingConfirmationId });
  if (result.highValue && pending.pendingApprovalStage === "NORMAL") {
    const { high_value_challenge_id } = z.object({
      high_value_confirmation_required: z.literal(true), high_value_challenge_id: z.string().min(32)
    }).parse(result.highValue);
    const next = await call("preview_order", { high_value_challenge_id });
    const preview = await registerPreview(conversationId, next.preview, high_value_challenge_id);
    return { kind: "challenge", preview } as const;
  }
  const order = orderSchema.parse(result.order);
  await invalidatePendingPreview(conversationId);
  return { kind: "placed", order } as const;
}
