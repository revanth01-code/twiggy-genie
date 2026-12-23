-- CreateEnum
CREATE TYPE "GenieMessageRole" AS ENUM ('USER', 'ASSISTANT', 'TOOL');

-- CreateEnum
CREATE TYPE "GenieApprovalStage" AS ENUM ('NONE', 'NORMAL', 'HIGH_VALUE_FINAL');

-- CreateTable
CREATE TABLE "GenieConversation" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "activeTurnId" TEXT,
    "turnStartedAt" TIMESTAMP(3),
    "pendingApprovalStage" "GenieApprovalStage" NOT NULL DEFAULT 'NONE',
    "pendingConfirmationId" TEXT,
    "pendingChallengeId" TEXT,
    "pendingPreviewHash" TEXT,
    "pendingCartVersion" INTEGER,
    "pendingProfileVersion" INTEGER,
    "pendingPreviewExpiresAt" TIMESTAMP(3),
    "pendingOrderSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GenieConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GenieMessage" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "clientMessageId" TEXT,
    "role" "GenieMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "structuredEvents" JSONB,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "totalTokens" INTEGER,
    "mcpToolCalls" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GenieMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GenieConversation_userId_updatedAt_idx" ON "GenieConversation"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "GenieConversation_activeTurnId_idx" ON "GenieConversation"("activeTurnId");

-- CreateIndex
CREATE INDEX "GenieMessage_conversationId_createdAt_idx" ON "GenieMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GenieMessage_conversationId_clientMessageId_key" ON "GenieMessage"("conversationId", "clientMessageId");

-- AddForeignKey
ALTER TABLE "GenieConversation" ADD CONSTRAINT "GenieConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenieMessage" ADD CONSTRAINT "GenieMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "GenieConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
