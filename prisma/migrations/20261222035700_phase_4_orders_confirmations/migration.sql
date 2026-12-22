-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ConfirmationStage" AS ENUM ('NORMAL', 'HIGH_VALUE_CHALLENGE', 'HIGH_VALUE_FINAL');

-- CreateTable
CREATE TABLE "Order" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "restaurantNameSnapshot" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PLACED',
    "totalPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "deliveryAddressSnapshot" TEXT NOT NULL,
    "deliveryCitySnapshot" TEXT NOT NULL,
    "deliveryLatitudeSnapshot" DOUBLE PRECISION NOT NULL,
    "deliveryLongitudeSnapshot" DOUBLE PRECISION NOT NULL,
    "estimatedEtaMinutes" INTEGER NOT NULL,
    "dietaryRestrictionsSnapshot" TEXT[],
    "allergenRestrictionsSnapshot" TEXT[],
    "confirmationId" TEXT NOT NULL,
    "nextTransitionAt" TIMESTAMP(3),
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "originalDishId" TEXT NOT NULL,
    "dishNameSnapshot" TEXT NOT NULL,
    "vegTypeSnapshot" "VegType" NOT NULL,
    "jainFriendlySnapshot" BOOLEAN NOT NULL,
    "allergensSnapshot" TEXT[],
    "unitPricePaise" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "subtotalPaise" INTEGER NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderConfirmation" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "cartVersion" INTEGER NOT NULL,
    "profileVersion" INTEGER NOT NULL,
    "canonicalSnapshot" JSONB NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "expiry" TIMESTAMP(3) NOT NULL,
    "stage" "ConfirmationStage" NOT NULL,
    "previousConfirmationId" TEXT,
    "challengeId" TEXT,
    "consumedAt" TIMESTAMP(3),
    "invalidatedAt" TIMESTAMP(3),
    "associatedOrderId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStatusHistory" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "transitionAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,

    CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Order_confirmationId_key" ON "Order"("confirmationId");

-- CreateIndex
CREATE INDEX "Order_userId_createdAt_idx" ON "Order"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_status_nextTransitionAt_idx" ON "Order"("status", "nextTransitionAt");

-- CreateIndex
CREATE INDEX "Order_restaurantId_idx" ON "Order"("restaurantId");

-- CreateIndex
CREATE INDEX "OrderItem_originalDishId_idx" ON "OrderItem"("originalDishId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_orderId_originalDishId_key" ON "OrderItem"("orderId", "originalDishId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderConfirmation_tokenHash_key" ON "OrderConfirmation"("tokenHash");

-- CreateIndex
CREATE INDEX "OrderConfirmation_userId_cartId_idx" ON "OrderConfirmation"("userId", "cartId");

-- CreateIndex
CREATE INDEX "OrderConfirmation_snapshotHash_idx" ON "OrderConfirmation"("snapshotHash");

-- CreateIndex
CREATE INDEX "OrderConfirmation_expiry_idx" ON "OrderConfirmation"("expiry");

-- CreateIndex
CREATE INDEX "OrderConfirmation_associatedOrderId_idx" ON "OrderConfirmation"("associatedOrderId");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_orderId_transitionAt_idx" ON "OrderStatusHistory"("orderId", "transitionAt");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderConfirmation" ADD CONSTRAINT "OrderConfirmation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderConfirmation" ADD CONSTRAINT "OrderConfirmation_associatedOrderId_fkey" FOREIGN KEY ("associatedOrderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
