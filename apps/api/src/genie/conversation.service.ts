import { createHash } from "node:crypto";
import {publicActionSchema,selectionSchema} from "@twiggy/shared";
import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { CommerceError } from "../common/errors.js";

const chatTurn = z.object({
  conversationId: z.string().uuid(),
  selection:selectionSchema.optional(),
  previewVersion: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(4000),
  clientMessageId: z.string().trim().min(1).max(128)
}).strict();

// The button supplies only an opaque proposal ID. Free text, selection and
// checkout credentials must never ride along with a change approval.
export const chatInputSchema = z.union([
  chatTurn.extend({ actionId: z.never().optional() }),
  chatTurn.pick({ conversationId:true, clientMessageId:true })
    .extend({ actionId: z.string().uuid() }).strict()
    .transform(input=>({...input,message:"Approve change",selection:undefined,previewVersion:undefined}))
]);

export async function createConversation(userId: string) {
  return prisma.genieConversation.create({
    data: { userId },
    include: { messages: { orderBy: { createdAt: "asc" } } }
  });
}

export async function listConversations(userId: string, page: number, limit: number) {
  const [items, total] = await Promise.all([
    prisma.genieConversation.findMany({
      where: { userId },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: { messages: { orderBy: { createdAt: "desc" }, take: 1 } }
    }),
    prisma.genieConversation.count({ where: { userId } })
  ]);
  return { items: items.map(publicConversation), page, limit, total };
}

export async function getConversation(userId: string, conversationId: string) {
  const conversation = await prisma.genieConversation.findFirst({
    where: { id: conversationId, userId },
    include: { messages: { orderBy: { createdAt: "asc" } } }
  });
  if (!conversation) {
    throw new CommerceError("NOT_FOUND", "Conversation not found", 404);
  }
  return conversation;
}

export async function deleteConversation(userId: string, conversationId: string) {
  const conversation = await prisma.genieConversation.findFirst({
    where: { id: conversationId, userId }
  });
  if (!conversation) {
    throw new CommerceError("NOT_FOUND", "Conversation not found", 404);
  }
  await prisma.genieConversation.delete({ where: { id: conversationId } });
  return { success: true };
}

// Longer than the maximum 128-character public key. The existing composite
// unique index binds one response to its request even if timestamps collide.
export function replyKey(clientMessageId: string) {
  return "reply:" + createHash("sha512").update(clientMessageId).digest("hex");
}

export async function beginTurn(
  userId: string,
  conversationId: string,
  clientMessageId: string,
  content: string
) {
  const conversation = await prisma.genieConversation.findFirst({
    where: { id: conversationId, userId }
  });
  if (!conversation) {
    throw new CommerceError("NOT_FOUND", "Conversation not found", 404);
  }
  const existing = await prisma.genieMessage.findUnique({
    where: {
      conversationId_clientMessageId: { conversationId, clientMessageId }
    }
  });
  if (existing) {
    const assistant = await prisma.genieMessage.findUnique({
      where: { conversationId_clientMessageId: { conversationId, clientMessageId: replyKey(clientMessageId) } }
    });
    return { duplicate: true as const, conversation, existing, assistant: assistant?.role === "ASSISTANT" ? assistant : null };
  }
  const staleActiveTurn =
    conversation.activeTurnId &&
    conversation.turnStartedAt &&
    conversation.turnStartedAt.getTime() < Date.now() - 120_000;
  if (conversation.activeTurnId && !staleActiveTurn) {
    throw new CommerceError("CONCURRENT_TURN", "A turn is already in progress", 409);
  }
  await prisma.$transaction(async tx => {
    const claimed = await tx.genieConversation.updateMany({
      where: { id: conversationId, userId, version: conversation.version },
      data: { activeTurnId: clientMessageId, turnStartedAt: new Date(), version: { increment: 1 } }
    });
    if (!claimed.count) throw new CommerceError("CONCURRENT_TURN", "Conversation changed", 409);
    await tx.genieMessage.create({
      data: { conversationId, clientMessageId, role: "USER", content, mcpToolCalls: 0 }
    });
  });
  return { duplicate: false as const };
}

export function publicEvents(events: Awaited<ReturnType<typeof getConversation>>["messages"][number]["structuredEvents"]) {
  if (!Array.isArray(events)) return events;
  return events.flatMap(event => {
    if (!event || typeof event !== "object" || Array.isArray(event) || event.event !== "action_proposed") return [event];
    const data = publicActionSchema.safeParse(event.data);
    return data.success ? [{event:"action_proposed",data:data.data}] : [];
  });
}

export function publicConversation(row: Awaited<ReturnType<typeof getConversation>>) {
  const { id, title, createdAt, updatedAt, messages, pendingApprovalStage, pendingPreviewExpiresAt } = row;
  const visible = messages.map(message => ({...message, clientMessageId:message.role==='ASSISTANT'?null:message.clientMessageId, structuredEvents:publicEvents(message.structuredEvents)}));
  return { id, title, createdAt, updatedAt, messages:visible, pendingApprovalStage, pendingPreviewExpiresAt,
    pendingCartVersion: row.pendingCartVersion, pendingProfileVersion: row.pendingProfileVersion,
    turnInProgress: Boolean(row.activeTurnId && row.turnStartedAt && Date.now() - row.turnStartedAt.getTime() < 120_000) };
}

function isTransientDbError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code && ["P1001", "P1002", "P1017", "P2024"].includes(code)) return true;
  if (error instanceof Error && /closed the connection|connection|ECONNRESET|ETIMEDOUT/i.test(error.message)) {
    return true;
  }
  return false;
}

export async function persistAssistantMessage(
  conversationId: string,
  clientMessageId: string,
  content: string,
  usage: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    mcpToolCalls: number;
    latencyMs: number;
  },
  structuredEvents: unknown
) {
  const start = performance.now();
  const runWrite = () =>
    prisma.$transaction([
      prisma.genieMessage.create({
        data: {
          conversationId,
          role: "ASSISTANT",
          clientMessageId: replyKey(clientMessageId),
          content,
          structuredEvents: structuredEvents as object,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          totalTokens: usage.totalTokens,
          mcpToolCalls: usage.mcpToolCalls,
          latencyMs: usage.latencyMs
        }
      }),
      prisma.genieConversation.update({
        where: { id: conversationId, activeTurnId: clientMessageId },
        data: {
          activeTurnId: null,
          turnStartedAt: null,
          updatedAt: new Date()
        }
      })
    ]);

  try {
    await runWrite();
  } catch (err) {
    if (!isTransientDbError(err)) {
      await prisma.genieConversation
        .updateMany({
          where: { id: conversationId, activeTurnId: clientMessageId },
          data: { activeTurnId: null, turnStartedAt: null }
        })
        .catch(() => {});
      throw err;
    }
    await new Promise((r) => setTimeout(r, 150));
    try {
      await runWrite();
    } catch (retryErr) {
      await prisma.genieConversation
        .updateMany({
          where: { id: conversationId, activeTurnId: clientMessageId },
          data: { activeTurnId: null, turnStartedAt: null }
        })
        .catch(() => {});
      throw retryErr;
    }
  }
  if (process.env.MCP_QUERY_TIMING === "true") console.info("timing persist", Math.round(performance.now() - start));
}

