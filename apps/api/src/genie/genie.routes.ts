import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticatedUser } from "../common/auth.js";
import { CommerceError } from "../common/errors.js";
import { startSse, writeSse, endSse } from "./event-stream.js";
import {
  beginTurn, publicConversation,
  chatInputSchema,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations
} from "./conversation.service.js";
import { runGenieTurn } from "./genie.service.js";

const inFlightByUser = new Map<string, number>();

export async function registerGenieRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/genie/conversations", async (request) => {
    const user = await authenticatedUser(request);
    return publicConversation(await createConversation(user.id));
  });

  app.get("/api/genie/conversations", async (request) => {
    const user = await authenticatedUser(request);
    const query = z.object({
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().positive().max(50).default(20)
    }).safeParse(request.query);
    if (!query.success) {
      throw new CommerceError("VALIDATION_ERROR", "Invalid conversation pagination", 400);
    }
    return listConversations(user.id, query.data.page, query.data.limit);
  });

  app.get("/api/genie/conversations/:conversationId", async (request) => {
    const user = await authenticatedUser(request);
    const { conversationId } = request.params as { conversationId: string };
    return publicConversation(await getConversation(user.id, conversationId));
  });

  app.delete("/api/genie/conversations/:conversationId", async (request) => {
    const user = await authenticatedUser(request);
    const { conversationId } = request.params as { conversationId: string };
    return deleteConversation(user.id, conversationId);
  });

  app.post("/api/genie/chat", async (request, reply) => {
    const user = await authenticatedUser(request);
    const parsed = chatInputSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new CommerceError("VALIDATION_ERROR", "Invalid Genie chat input", 400, {
        issues: parsed.error.issues
      });
    }
    const activeCount = inFlightByUser.get(user.id) ?? 0;
    if (activeCount >= 4) {
      throw new CommerceError("GENIE_RATE_LIMITED", "Too many concurrent Genie turns", 429);
    }
    inFlightByUser.set(user.id, activeCount + 1);
    // A hijacked SSE response bypasses Fastify’s normal header flush.
    const origin = reply.getHeader("access-control-allow-origin");
    if (typeof origin === "string") reply.raw.setHeader("access-control-allow-origin", origin);
    reply.hijack();
    startSse(reply.raw);
    const abortController = new AbortController();
    reply.raw.on("close", () => abortController.abort());
    try {
      const claimStart = Date.now();
      const began = await beginTurn(user.id, parsed.data.conversationId, parsed.data.clientMessageId, parsed.data.message);
      if (began.duplicate) {
        if (!began.assistant) {
          writeSse(reply.raw, {
            id:"replay",event:"error",
            data:{code:"TURN_UNRESOLVED",message:"This turn has no saved receipt. Refresh your chat, cart and orders before continuing."}
          });
        } else if (began.assistant.content) {
          writeSse(reply.raw, {
            id: "replay",
            event: "text_delta",
            data: { delta: began.assistant.content }
          });
        }
        writeSse(reply.raw, {
          id: "replay",
          event: "message_end",
          data: { messageId: began.assistant?.id ?? "duplicate" }
        });

        return;
      }
      const bearerToken = typeof request.headers.authorization === "string"
        ? request.headers.authorization.slice("Bearer ".length)
        : "";
      if (!bearerToken) {
        throw new CommerceError("UNAUTHORIZED", "A valid bearer token is required", 401);
      }
      await runGenieTurn({
        conversationId: parsed.data.conversationId,
        clientMessageId: parsed.data.clientMessageId,
        message: parsed.data.message,
        selection:parsed.data.selection,
        actionId: parsed.data.actionId,
        claimMs: Date.now()-claimStart,
        previewVersion: parsed.data.previewVersion,
        bearerToken,
        response: reply.raw,
        abortSignal: abortController.signal,
        user
      });
    } catch (error) {
      const code = error instanceof CommerceError ? error.code : "INTERNAL_ERROR";
      const message = error instanceof CommerceError
        ? error.message
        : "The Genie turn could not be completed.";
      writeSse(reply.raw, {
        id: "error",
        event: "error",
        data: { code, message }
      });
      writeSse(reply.raw, { id: "end", event: "message_end", data: { messageId: "error" } });
    } finally {
      const remaining = (inFlightByUser.get(user.id) ?? 1) - 1;
      if (remaining) inFlightByUser.set(user.id, remaining);
      else inFlightByUser.delete(user.id);
      endSse(reply.raw);
    }
  });

  app.post("/api/genie/confirm", async (request) => {
    const user = await authenticatedUser(request);
    const parsed = z.object({
      conversationId: z.string().uuid(),
      previewVersion: z.string().min(1).max(128),
      clientMessageId: z.string().trim().min(1).max(128)
    }).strict().safeParse(request.body);
    if (!parsed.success) {
      throw new CommerceError("VALIDATION_ERROR", "Invalid confirmation action", 400);
    }
    const conversation = await getConversation(user.id, parsed.data.conversationId);
    const pendingSnapshot = z.object({ previewVersion: z.string().uuid() }).safeParse(conversation.pendingOrderSnapshot);
    if (conversation.pendingApprovalStage === "NONE" ||
        !conversation.pendingPreviewExpiresAt || conversation.pendingPreviewExpiresAt <= new Date() ||
        !pendingSnapshot.success || pendingSnapshot.data.previewVersion !== parsed.data.previewVersion) {
      throw new CommerceError("CONFIRMATION_INVALID", "Preview approval does not match the pending preview", 409);
    }
    return {
      success: true,
      nextAction: "POST /api/genie/chat",
      message: "yes",
      clientMessageId: parsed.data.clientMessageId
    };
  });
}
