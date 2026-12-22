import dotenv from "dotenv";
import { resolve } from "node:path";
import { decodeJwt } from "jose";
import { buildApp } from "../src/app.js";
import { prisma, disconnectDatabase } from "../src/config/prisma.js";
import { addCartItem, clearCart } from "../src/cart/cart.service.js";
import { cancelOrder, placeOrder, previewOrder } from "../src/orders/order.service.js";
import type { SafetyUser } from "../src/safety/safety.service.js";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config({ path: resolve(process.cwd(), ".env") });

async function createEvaluationUser(
  baseUrl: string,
  profile: { diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string[]; city: string; budget: number }
) {
  const response = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile)
  });
  if (!response.ok) throw new Error("Failed to create sandbox evaluation user");
  const body = await response.json() as { token: string };
  const subject = decodeJwt(body.token).sub;
  if (!subject) throw new Error("Evaluation token has no subject");
  const dbUser = await prisma.user.findUnique({ where: { id: subject } });
  if (!dbUser) throw new Error("Evaluation user was not persisted");
  const user: SafetyUser = {
    id: dbUser.id,
    city: dbUser.city,
    latitude: dbUser.latitude,
    longitude: dbUser.longitude,
    diet: dbUser.diet,
    allergens: dbUser.allergens,
    defaultBudgetPaise: dbUser.defaultBudgetPaise,
    profileVersion: dbUser.profileVersion
  };
  return { user };
}

async function main(): Promise<void> {
  process.env.NODE_ENV = "test";
  const app = await buildApp();
  await prisma.$queryRaw`SELECT 1`;
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("Could not determine test server address");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const same = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300
  });
  await clearCart(same.user);
  await addCartItem(same.user, "D2114", 1);
  const samePreview = await previewOrder(same.user, {});
  await Promise.allSettled([
    placeOrder(same.user, { confirmation_id: samePreview.confirmation_id }),
    placeOrder(same.user, { confirmation_id: samePreview.confirmation_id })
  ]);
  const sameOrders = await prisma.order.count({ where: { userId: same.user.id } });
  if (sameOrders !== 1) throw new Error(`Same-confirmation race created ${sameOrders} orders`);

  const different = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300
  });
  await clearCart(different.user);
  await addCartItem(different.user, "D2114", 1);
  const firstPreview = await previewOrder(different.user, {});
  const secondPreview = await previewOrder(different.user, {});
  await Promise.allSettled([
    placeOrder(different.user, { confirmation_id: firstPreview.confirmation_id }),
    placeOrder(different.user, { confirmation_id: secondPreview.confirmation_id })
  ]);
  const differentOrders = await prisma.order.count({ where: { userId: different.user.id } });
  if (differentOrders !== 1) throw new Error(`Different-confirmation race created ${differentOrders} orders`);

  const cartRace = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300
  });
  await clearCart(cartRace.user);
  await addCartItem(cartRace.user, "D2114", 1);
  const cartPreview = await previewOrder(cartRace.user, {});
  await Promise.allSettled([
    placeOrder(cartRace.user, { confirmation_id: cartPreview.confirmation_id }),
    clearCart(cartRace.user)
  ]);
  const cartRaceOrders = await prisma.order.count({ where: { userId: cartRace.user.id } });
  if (cartRaceOrders > 1) throw new Error("Cart-clear race created duplicate orders");

  const profileRace = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300
  });
  await clearCart(profileRace.user);
  await addCartItem(profileRace.user, "D2114", 1);
  const profilePreview = await previewOrder(profileRace.user, {});
  await Promise.allSettled([
    placeOrder(profileRace.user, { confirmation_id: profilePreview.confirmation_id }),
    prisma.user.update({
      where: { id: profileRace.user.id },
      data: { diet: "nonveg", profileVersion: { increment: 1 } }
    })
  ]);
  const profileRaceOrders = await prisma.order.count({ where: { userId: profileRace.user.id } });
  if (profileRaceOrders > 1) throw new Error("Profile race created duplicate orders");

  const budgetRace = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300
  });
  await clearCart(budgetRace.user);
  await addCartItem(budgetRace.user, "D2114", 1);
  const budgetPreview = await previewOrder(budgetRace.user, {});
  await Promise.allSettled([
    placeOrder(budgetRace.user, { confirmation_id: budgetPreview.confirmation_id }),
    prisma.user.update({
      where: { id: budgetRace.user.id },
      data: { defaultBudgetPaise: 100, profileVersion: { increment: 1 } }
    })
  ]);
  const budgetRaceOrders = await prisma.order.count({ where: { userId: budgetRace.user.id } });
  if (budgetRaceOrders > 1) throw new Error("Budget race created duplicate orders");

  const concurrentAdds = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300
  });
  await clearCart(concurrentAdds.user);
  await Promise.allSettled([
    addCartItem(concurrentAdds.user, "D2114", 1),
    addCartItem(concurrentAdds.user, "D2114", 1)
  ]);
  const overBudgetCart = await prisma.cart.findUnique({
    where: { userId: concurrentAdds.user.id },
    include: { items: true }
  });
  const itemQuantity = overBudgetCart?.items[0]?.quantity ?? 0;
  if (itemQuantity > 1) throw new Error("Concurrent additions exceeded the effective budget invariant");

  const crossRestaurant = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: [], city: "Bengaluru", budget: 500
  });
  await clearCart(crossRestaurant.user);
  await Promise.allSettled([
    addCartItem(crossRestaurant.user, "D2114", 1),
    addCartItem(crossRestaurant.user, "D0001", 1)
  ]);
  const crossCart = await prisma.cart.findUnique({
    where: { userId: crossRestaurant.user.id },
    include: { items: true }
  });
  if ((crossCart?.items.length ?? 0) !== 1) throw new Error("Cross-restaurant race mixed cart items");

  const highValue = await createEvaluationUser(baseUrl, {
    diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000
  });
  await clearCart(highValue.user);
  await addCartItem(highValue.user, "D0621", 5);
  const highPreview = await previewOrder(highValue.user, {});
  if (!highPreview.requires_additional_confirmation) throw new Error("High-value preview did not require a challenge");
  const highResult = await placeOrder(highValue.user, { confirmation_id: highPreview.confirmation_id });
  if (!("high_value_confirmation_required" in highResult) || highResult.high_value_confirmation_required !== true) {
    throw new Error("High-value first stage placed or did not challenge correctly");
  }
  const highOrders = await prisma.order.count({ where: { userId: highValue.user.id } });
  if (highOrders !== 0) throw new Error("High-value first stage created an order");

  const cancellationRace = await createEvaluationUser(baseUrl, {
    diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300
  });
  await clearCart(cancellationRace.user);
  await addCartItem(cancellationRace.user, "D2114", 1);
  const cancellationPreview = await previewOrder(cancellationRace.user, {});
  const cancellationPlaced = await placeOrder(cancellationRace.user, {
    confirmation_id: cancellationPreview.confirmation_id
  });
  if (!("order" in cancellationPlaced) || !cancellationPlaced.order) {
    throw new Error("Cancellation race order was not placed");
  }
  const cancellationRaceOrderId = cancellationPlaced.order.id;
  await Promise.allSettled([
    cancelOrder(cancellationRace.user, cancellationRaceOrderId, { reason: "Concurrent race" }),
    prisma.$transaction(async (tx) => {
      const transitioned = await tx.order.updateMany({
        where: { id: cancellationRaceOrderId, status: "PLACED" },
        data: { status: "ACCEPTED", nextTransitionAt: null }
      });
      if (transitioned.count === 1) {
        await tx.orderStatusHistory.create({
          data: { orderId: cancellationRaceOrderId, status: "ACCEPTED" }
        });
      }
    })
  ]);
  const finalCancellationRaceOrder = await prisma.order.findUnique({
    where: { id: cancellationRaceOrderId }
  });
  if (!finalCancellationRaceOrder ||
      !["ACCEPTED", "CANCELLED"].includes(finalCancellationRaceOrder.status)) {
    throw new Error("Cancellation/simulator race produced an invalid lifecycle state");
  }

  await app.close();
  await disconnectDatabase();
  console.log(JSON.stringify({
    sameConfirmationOrders: sameOrders,
    differentConfirmationOrders: differentOrders,
    cartRaceOrders,
    profileRaceOrders,
    budgetRaceOrders,
    concurrentAddQuantity: itemQuantity,
    crossRestaurantItems: crossCart?.items.length ?? 0,
    highValueFirstStageOrders: highOrders
  }));
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Concurrency verification failed");
  process.exitCode = 1;
});
