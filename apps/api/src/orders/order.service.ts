import { published } from "./order-events.js";
import { z } from "zod";
import { CITY_FALLBACK_COORDINATES } from "@twiggy/shared";
import { prisma } from "../config/prisma.js";
import { readEnvironment } from "../config/env.js";
import { CommerceError } from "../common/errors.js";
import { estimatedEtaMinutes } from "../delivery/eta.service.js";
import { effectiveBudget, validateAllergens, validateDiet } from "../safety/safety.service.js";
import type { SafetyUser, CartConstraints } from "../safety/safety.service.js";
import { createOpaqueToken, hashSnapshot, hashToken } from "../confirmations/confirmation.service.js";
import { notifyOrderSimulator } from "../simulator/order-simulator.js";

export const placeOrderSchema = z.object({
  confirmation_id: z.string().min(32).max(256)
}).strict();

export const cancelOrderSchema = z.object({
  reason: z.string().trim().min(1).max(500).optional()
}).strict();

function constraintsFromCart(cart: {
  excludedAllergens: string[];
  requestedDiet: string | null;
  maxBudgetPaise: number | null;
  maxEtaMinutes: number | null;
  minSpiceLevel: number | null;
  maxSpiceLevel: number | null;
}): CartConstraints {
  return {
    excludedAllergens: cart.excludedAllergens,
    ...(cart.requestedDiet ? { diet: cart.requestedDiet as CartConstraints["diet"] } : {}),
    ...(cart.maxBudgetPaise !== null ? { maxBudgetPaise: cart.maxBudgetPaise } : {}),
    ...(cart.maxEtaMinutes !== null ? { maxEtaMinutes: cart.maxEtaMinutes } : {}),
    ...(cart.minSpiceLevel !== null ? { minSpiceLevel: cart.minSpiceLevel } : {}),
    ...(cart.maxSpiceLevel !== null ? { maxSpiceLevel: cart.maxSpiceLevel } : {})
  };
}

function deliveryLocation(user: SafetyUser) {
  if (user.latitude !== null && user.longitude !== null) {
    return { latitude: user.latitude, longitude: user.longitude, address: user.address ?? null, estimated: false };
  }
  const fallback = CITY_FALLBACK_COORDINATES[user.city as keyof typeof CITY_FALLBACK_COORDINATES];
  return fallback
    ? { ...fallback, address: user.address ?? null, estimated: true }
    : { latitude: 0, longitude: 0, address: user.address ?? null, estimated: true };
}

async function serialize<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof Object && "code" in error &&
          (error as { code?: string }).code === "P2034") continue;
      throw error;
    }
  }
  throw new CommerceError("VALIDATION_ERROR", "Order operation conflicted with a concurrent update", 409);
}

async function buildSnapshot(user: SafetyUser) {
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      restaurant: true,
      items: {
        include: { dish: { include: { restaurant: true } } },
        orderBy: [{ dishId: "asc" }]
      }
    }
  });
  if (!cart || cart.items.length === 0 || !cart.restaurant) {
    throw new CommerceError("CART_EMPTY", "Cannot preview or place an empty cart", 409);
  }
  if (cart.profileVersion !== user.profileVersion) {
    throw new CommerceError("PROFILE_CHANGED", "Cart was created with an older profile", 409);
  }
  if (cart.restaurant.city !== user.city) {
    throw new CommerceError("CITY_MISMATCH", "Cart restaurant is outside the user's city", 409);
  }
  if (!cart.restaurant.isOpen) {
    throw new CommerceError("RESTAURANT_CLOSED", "Cart restaurant is closed", 409);
  }
  const constraints = constraintsFromCart(cart);
  const location = deliveryLocation(user);
  let totalPaise = 0;
  let maxPrep = 0;
  const items = cart.items.map((item) => {
    const dish = item.dish;
    validateDiet(user, dish, constraints);
    validateAllergens(user, dish, constraints);
    if (constraints.minSpiceLevel !== undefined && dish.spiceLevel < constraints.minSpiceLevel) {
      throw new CommerceError("CART_CONSTRAINT_CONFLICT", "Cart conflicts with spice constraints", 409);
    }
    if (constraints.maxSpiceLevel !== undefined && dish.spiceLevel > constraints.maxSpiceLevel) {
      throw new CommerceError("CART_CONSTRAINT_CONFLICT", "Cart conflicts with spice constraints", 409);
    }
    totalPaise += dish.pricePaise * item.quantity;
    maxPrep = Math.max(maxPrep, dish.prepMinutes);
    return {
      dishId: dish.id,
      name: dish.name,
      quantity: item.quantity,
      unitPricePaise: dish.pricePaise,
      subtotalPaise: dish.pricePaise * item.quantity,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
      prepMinutes: dish.prepMinutes
    };
  });
  const budget = effectiveBudget(user, constraints);
  if (totalPaise > budget) {
    throw new CommerceError("BUDGET_EXCEEDED", "Cart total exceeds the effective budget", 409, {
      requestedTotalPaise: totalPaise,
      effectiveBudgetPaise: budget
    });
  }
  const eta = estimatedEtaMinutes(
    cart.restaurant.latitude,
    cart.restaurant.longitude,
    location.latitude,
    location.longitude,
    maxPrep
  );
  if (constraints.maxEtaMinutes !== undefined && eta > constraints.maxEtaMinutes) {
    throw new CommerceError("ETA_EXCEEDED", "Cart ETA exceeds the constraint", 409);
  }
  const dishIdsAndQuantities = items
    .map((item) => ({ dishId: item.dishId, quantity: item.quantity }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId));
  const unitPrices = items
    .map((item) => ({ dishId: item.dishId, unitPricePaise: item.unitPricePaise }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId));
  const snapshot = {
    userId: user.id,
    cartId: cart.id,
    cartVersion: cart.version,
    profileVersion: user.profileVersion,
    restaurantId: cart.restaurant.id,
    restaurantName: cart.restaurant.name,
    dishIdsAndQuantities,
    unitPrices,
    totalPaise,
    dietaryRestrictions: [user.diet],
    allergenRestrictions: [...new Set([...user.allergens, ...(constraints.excludedAllergens ?? [])])].sort(),
    budgetPaise: budget,
    maxEtaMinutes: constraints.maxEtaMinutes ?? null,
    deliveryLocation: {
      city: user.city,
      address: location.address,
      latitude: location.latitude,
      longitude: location.longitude,
      estimated: location.estimated
    },
    restaurantOpen: cart.restaurant.isOpen
  };
  return { cart, items, totalPaise, eta, constraints, location, snapshot };
}

export async function previewOrder(user: SafetyUser, body: unknown) {
  const env = readEnvironment();
  const parsed = z.object({
    high_value_challenge_id: z.string().min(32).max(256).optional()
  }).strict().safeParse(body ?? {});
  if (!parsed.success) {
    throw new CommerceError("VALIDATION_ERROR", "Invalid order preview input", 400, { issues: parsed.error.issues });
  }
  const current = await buildSnapshot(user);
  const snapshotHash = hashSnapshot(current.snapshot);
  const expiresAt = new Date(Date.now() + env.confirmationTtlSeconds * 1000);
  return serialize(() => prisma.$transaction(async (tx) => {
    let stage: "NORMAL" | "HIGH_VALUE_FINAL" = "NORMAL";
    let previousConfirmationId: string | null = null;
    if (parsed.data.high_value_challenge_id) {
      const challenge = await tx.orderConfirmation.findUnique({
        where: { tokenHash: hashToken(parsed.data.high_value_challenge_id) }
      });
      if (!challenge ||
          challenge.userId !== user.id ||
          challenge.stage !== "HIGH_VALUE_CHALLENGE" ||
          !challenge.consumedAt ||
          challenge.invalidatedAt ||
          challenge.expiry < new Date()) {
        throw new CommerceError("INVALID_CONFIRMATION_STAGE", "High-value challenge is invalid or expired", 409);
      }
      if (challenge.snapshotHash !== snapshotHash) {
        throw new CommerceError("CART_CHANGED", "Cart snapshot changed since challenge", 409);
      }
      stage = "HIGH_VALUE_FINAL";
      previousConfirmationId = challenge.id;
    }
    await tx.orderConfirmation.updateMany({
      where: { userId: user.id, cartId: current.cart.id, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: new Date() }
    });
    const opaqueToken = createOpaqueToken();
    await tx.orderConfirmation.create({
      data: {
        tokenHash: hashToken(opaqueToken),
        userId: user.id,
        cartId: current.cart.id,
        cartVersion: current.cart.version,
        profileVersion: user.profileVersion,
        canonicalSnapshot: current.snapshot,
        snapshotHash,
        totalPaise: current.totalPaise,
        expiry: expiresAt,
        stage,
        previousConfirmationId
      }
    });
    const previewRestaurant = current.cart.restaurant;
    if (!previewRestaurant) {
      throw new CommerceError("CART_CHANGED", "Cart restaurant changed after preview", 409);
    }
    return {
      confirmation_id: opaqueToken,
      currency: "INR",
      restaurant: {
        id: previewRestaurant.id,
        name: previewRestaurant.name,
        city: previewRestaurant.city
      },
      items: current.items,
      totalPaise: current.totalPaise,
      estimatedEtaMinutes: current.eta,
      expires_at: expiresAt.toISOString(),
      requires_additional_confirmation:
        stage === "NORMAL" && current.totalPaise > env.highValueThresholdPaise,
      deliveryAddress: current.location.address ?? `Estimated ${user.city} city-centre address`,
      deliveryCity: user.city,
      estimatedLocationUsed: current.location.estimated,
      applicableRestrictions: {
        diet: user.diet,
        savedAllergens: user.allergens,
        excludedAllergens: current.constraints.excludedAllergens ?? [],
        effectiveBudgetPaise: effectiveBudget(user, current.constraints),
        maxEtaMinutes: current.constraints.maxEtaMinutes ?? null
      }
    };
  }, { isolationLevel: "Serializable", timeout: 10000 }));
}

export async function placeOrder(user: SafetyUser, body: unknown) {
  const parsed = placeOrderSchema.safeParse(body);
  if (!parsed.success) {
    throw new CommerceError("CONFIRMATION_REQUIRED", "A valid confirmation_id is required", 400, { issues: parsed.error.issues });
  }
  const env = readEnvironment();
  const tokenHash = hashToken(parsed.data.confirmation_id);
  const result = await serialize(() => prisma.$transaction(async (tx) => {
    const confirmation = await tx.orderConfirmation.findUnique({ where: { tokenHash } });
    if (!confirmation) throw new CommerceError("CONFIRMATION_INVALID", "Confirmation is invalid", 404);
    if (confirmation.userId !== user.id) {
      throw new CommerceError("CONFIRMATION_OWNER_MISMATCH", "Confirmation belongs to another user", 403);
    }
    if (confirmation.invalidatedAt) {
      throw new CommerceError("CONFIRMATION_INVALID", "Confirmation has been invalidated", 409);
    }
    if (confirmation.expiry < new Date()) {
      await tx.orderConfirmation.update({ where: { id: confirmation.id }, data: { invalidatedAt: new Date() } });
      throw new CommerceError("CONFIRMATION_EXPIRED", "Confirmation has expired", 410);
    }
    if (confirmation.consumedAt) {
      const replay = await tx.order.findUnique({
        where: { confirmationId: tokenHash },
        include: { items: true, statusHistory: { orderBy: [{ transitionAt: "asc" }] } }
      });
      if (replay) return { order: replay, replayed: true };
      throw new CommerceError("CONFIRMATION_ALREADY_USED", "Confirmation has already been used", 409);
    }
    if (confirmation.stage === "NORMAL" && confirmation.totalPaise > env.highValueThresholdPaise) {
      await tx.orderConfirmation.update({
        where: { id: confirmation.id },
        data: { stage: "HIGH_VALUE_CHALLENGE", consumedAt: new Date() }
      });
      await tx.orderConfirmation.updateMany({
        where: { cartId: confirmation.cartId, id: { not: confirmation.id }, consumedAt: null, invalidatedAt: null },
        data: { invalidatedAt: new Date() }
      });
      return {
        high_value_confirmation_required: true,
        high_value_challenge_id: parsed.data.confirmation_id,
        totalPaise: confirmation.totalPaise,
        currency: "INR",
        orderCreated: false
      };
    }
    if (confirmation.stage === "HIGH_VALUE_FINAL") {
      if (!confirmation.previousConfirmationId) {
        throw new CommerceError("INVALID_CONFIRMATION_STAGE", "Final confirmation has no first stage", 409);
      }
      const challenge = await tx.orderConfirmation.findUnique({ where: { id: confirmation.previousConfirmationId } });
      if (!challenge || challenge.stage !== "HIGH_VALUE_CHALLENGE" || !challenge.consumedAt ||
          challenge.invalidatedAt || challenge.expiry < new Date()) {
        throw new CommerceError("INVALID_CONFIRMATION_STAGE", "High-value first stage is not completed", 409);
      }
    } else if (confirmation.stage !== "NORMAL") {
      throw new CommerceError("INVALID_CONFIRMATION_STAGE", "This stage cannot place an order", 409);
    }

    const dbUser = await tx.user.findUnique({ where: { id: user.id } });
    if (!dbUser) throw new CommerceError("UNAUTHORIZED", "Authenticated user no longer exists", 401);
    if (dbUser.profileVersion !== confirmation.profileVersion) {
      throw new CommerceError("PROFILE_CHANGED", "Profile changed after preview", 409);
    }
    const cart = await tx.cart.findUnique({
      where: { id: confirmation.cartId },
      include: {
        restaurant: true,
        items: { include: { dish: true }, orderBy: [{ dishId: "asc" }] }
      }
    });
    if (!cart || cart.userId !== dbUser.id) {
      throw new CommerceError("CART_CHANGED", "Cart changed after preview", 409);
    }
    if (cart.version !== confirmation.cartVersion) {
      throw new CommerceError("CART_CHANGED", "Cart changed after preview", 409);
    }
    if (!cart.restaurant || cart.items.length === 0) {
      throw new CommerceError("CART_CHANGED", "Cart changed after preview", 409);
    }
    if (!cart.restaurant.isOpen) {
      throw new CommerceError("RESTAURANT_CLOSED", "Restaurant is closed", 409);
    }
    if (cart.restaurant.city !== dbUser.city) {
      throw new CommerceError("CITY_MISMATCH", "Restaurant is outside the delivery city", 409);
    }
    const effectiveUser: SafetyUser = {
      id: dbUser.id,
      city: dbUser.city,
      address: dbUser.address,
      latitude: dbUser.latitude,
      longitude: dbUser.longitude,
      diet: dbUser.diet,
      allergens: dbUser.allergens,
      defaultBudgetPaise: dbUser.defaultBudgetPaise,
      profileVersion: dbUser.profileVersion
    };
    const constraints = constraintsFromCart(cart);
    const location = deliveryLocation(effectiveUser);
    let totalPaise = 0;
    let maxPrep = 0;
    const snapshots = cart.items.map((item) => {
      const dish = item.dish;
      validateDiet(effectiveUser, dish, constraints);
      validateAllergens(effectiveUser, dish, constraints);
      totalPaise += dish.pricePaise * item.quantity;
      maxPrep = Math.max(maxPrep, dish.prepMinutes);
      return {
        originalDishId: dish.id,
        dishNameSnapshot: dish.name,
        vegTypeSnapshot: dish.vegType,
        jainFriendlySnapshot: dish.jainFriendly,
        allergensSnapshot: dish.allergens,
        unitPricePaise: dish.pricePaise,
        quantity: item.quantity,
        subtotalPaise: dish.pricePaise * item.quantity
      };
    });
    if (totalPaise > effectiveBudget(effectiveUser, constraints)) {
      throw new CommerceError("BUDGET_EXCEEDED", "Cart total exceeds the effective budget", 409);
    }
    const eta = estimatedEtaMinutes(
      cart.restaurant.latitude,
      cart.restaurant.longitude,
      location.latitude,
      location.longitude,
      maxPrep
    );
    if (constraints.maxEtaMinutes !== undefined && eta > constraints.maxEtaMinutes) {
      throw new CommerceError("ETA_EXCEEDED", "Cart ETA exceeds the constraint", 409);
    }
    const currentDishIds = snapshots
      .map((item) => ({ dishId: item.originalDishId, quantity: item.quantity }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId));
    const currentPrices = snapshots
      .map((item) => ({ dishId: item.originalDishId, unitPricePaise: item.unitPricePaise }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId));
    const canonical = confirmation.canonicalSnapshot as {
      dishIdsAndQuantities: Array<{ dishId: string; quantity: number }>;
      unitPrices: Array<{ dishId: string; unitPricePaise: number }>;
      restaurantId: string;
    };
    if (JSON.stringify(currentDishIds) !== JSON.stringify(canonical.dishIdsAndQuantities) ||
        JSON.stringify(currentPrices) !== JSON.stringify(canonical.unitPrices) ||
        totalPaise !== confirmation.totalPaise ||
        cart.restaurant.id !== canonical.restaurantId) {
      throw new CommerceError("PREVIEW_STALE", "Catalogue or cart changed after preview", 409);
    }

    const now = new Date();
    const nextTransitionAt = new Date(now.getTime() + env.simulatorAcceptedSeconds * 1000);
    const order = await tx.order.create({
      data: {
        userId: dbUser.id,
        restaurantId: cart.restaurant.id,
        restaurantNameSnapshot: cart.restaurant.name,
        status: "PLACED",
        totalPaise,
        currency: "INR",
        deliveryAddressSnapshot: location.address ?? `Estimated ${dbUser.city} city-centre address`,
        deliveryCitySnapshot: dbUser.city,
        deliveryLatitudeSnapshot: location.latitude,
        deliveryLongitudeSnapshot: location.longitude,
        estimatedEtaMinutes: eta,
        dietaryRestrictionsSnapshot: [dbUser.diet],
        allergenRestrictionsSnapshot: [...new Set([...dbUser.allergens, ...(constraints.excludedAllergens ?? [])])].sort(),
        confirmationId: tokenHash,
        nextTransitionAt,
        placedAt: now,
        items: { create: snapshots },
        statusHistory: { create: { status: "PLACED", transitionAt: now } }
      },
      include: { items: true, statusHistory: { orderBy: [{ transitionAt: "asc" }] } }
    });
    await tx.orderConfirmation.update({
      where: { id: confirmation.id },
      data: { consumedAt: now, associatedOrderId: order.id }
    });
    await tx.orderConfirmation.updateMany({
      where: { cartId: cart.id, id: { not: confirmation.id }, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: now }
    });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: null,
        excludedAllergens: [],
        requestedDiet: null,
        maxBudgetPaise: null,
        maxEtaMinutes: null,
        minSpiceLevel: null,
        maxSpiceLevel: null,
        profileVersion: dbUser.profileVersion,
        version: { increment: 1 }
      }
    });
    return { order, replayed: false };
  }, { isolationLevel: "Serializable", timeout: 10000 }));
  if (result.order && !result.replayed) { published(result.order); await notifyOrderSimulator(); }
  return result;
}

export async function listOrders(user: SafetyUser, query: Record<string, unknown>) {
  const parsed = z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(20),
    status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]).optional()
  }).safeParse(query);
  if (!parsed.success) throw new CommerceError("VALIDATION_ERROR", "Invalid order filters", 400);
  const where = { userId: user.id, ...(parsed.data.status ? { status: parsed.data.status } : {}) };
  const [items, total] = await Promise.all([
    prisma.order.findMany({
      where,
      include: { items: true, statusHistory: { orderBy: [{ transitionAt: "asc" }] } },
      orderBy: [{ placedAt: "desc" }, { id: "desc" }],
      skip: (parsed.data.page - 1) * parsed.data.limit,
      take: parsed.data.limit
    }),
    prisma.order.count({ where })
  ]);
  return { items, page: parsed.data.page, limit: parsed.data.limit, total };
}

export async function getOrder(user: SafetyUser, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId: user.id },
    include: { items: true, statusHistory: { orderBy: [{ transitionAt: "asc" }] } }
  });
  if (!order) throw new CommerceError("ORDER_NOT_FOUND", "Order not found", 404);
  return order;
}

export async function cancelOrder(user: SafetyUser, orderId: string, body: unknown) {
  const parsed = cancelOrderSchema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new CommerceError("VALIDATION_ERROR", "Invalid cancellation input", 400, { issues: parsed.error.issues });
  }
  const result = await serialize(() => prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, userId: user.id } });
    if (!order) throw new CommerceError("ORDER_NOT_FOUND", "Order not found", 404);
    if (order.status === "CANCELLED") return { order, changed:false as const };
    if (order.status === "DELIVERED" || order.status === "OUT_FOR_DELIVERY") {
      throw new CommerceError("ORDER_NOT_CANCELLABLE", "Order cannot be cancelled in this state", 409);
    }
    if (!["PLACED", "ACCEPTED", "PREPARING"].includes(order.status)) {
      throw new CommerceError("INVALID_ORDER_TRANSITION", "Order cannot be cancelled", 409);
    }
    const now = new Date();
    const updated=await tx.order.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancellationReason: parsed.data.reason ?? null,
        nextTransitionAt: null,
        statusHistory: { create: { status: "CANCELLED", transitionAt: now, reason: parsed.data.reason ?? null } }
      },
      include: { items: true, statusHistory: { orderBy: [{ transitionAt: "asc" }] } }
    });
    return { order:updated, changed:true as const };
  }, { isolationLevel: "Serializable", timeout: 10000 }));
  if(result.changed)published(result.order);
  return result.order;
}
