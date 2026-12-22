import type { FastifyInstance } from "fastify";
import { authenticatedUser } from "../common/auth.js";
import { cancelOrder, getOrder, listOrders, placeOrder, previewOrder } from "./order.service.js";
import { notifyOrderSimulator } from "../simulator/order-simulator.js";

export async function registerOrderRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/orders/preview", async (request) =>
    previewOrder(await authenticatedUser(request), request.body)
  );

  app.post("/api/orders/place", async (request) => {
    const result = await placeOrder(await authenticatedUser(request), request.body);
    if ("order" in result && !result.replayed) await notifyOrderSimulator();
    return result;
  });

  app.get("/api/orders", async (request) =>
    listOrders(await authenticatedUser(request), request.query as Record<string, unknown>)
  );

  app.get("/api/orders/:orderId", async (request) => {
    const { orderId } = request.params as { orderId: string };
    return getOrder(await authenticatedUser(request), orderId);
  });

  app.post("/api/orders/:orderId/cancel", async (request) => {
    const { orderId } = request.params as { orderId: string };
    return cancelOrder(await authenticatedUser(request), orderId, request.body);
  });
}
