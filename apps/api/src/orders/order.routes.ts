import { z } from "zod";
import { streamOrder } from "./order-events.js";
import { CommerceError } from "../common/errors.js";
import type { FastifyInstance } from "fastify";
import { authenticatedUser } from "../common/auth.js";
import { cancelOrder, getOrder, listOrders, placeOrder, previewOrder } from "./order.service.js";

export async function registerOrderRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/orders/preview", async (request) =>
    previewOrder(await authenticatedUser(request), request.body)
  );

  app.post("/api/orders/place", async (request) => {
    return placeOrder(await authenticatedUser(request), request.body);
  });

  app.get("/api/orders", async (request) =>
    listOrders(await authenticatedUser(request), request.query as Record<string, unknown>)
  );

  app.get("/api/orders/:orderId/events", async(request,reply)=>{
    const user=await authenticatedUser(request);
    const parsed=z.object({orderId:z.string().uuid()}).safeParse(request.params);
    if(!parsed.success) throw new CommerceError("VALIDATION_ERROR","Invalid order",400);
    await streamOrder(user.id,parsed.data.orderId,reply);
  });

  app.get("/api/orders/:orderId", async (request) => {
    const { orderId } = request.params as { orderId: string };
    return getOrder(await authenticatedUser(request), orderId);
  });

  app.post("/api/orders/:orderId/cancel", async (request) => {
    const { orderId } = request.params as { orderId: string };
    return cancelOrder(await authenticatedUser(request), orderId, request.body);
  });
}
