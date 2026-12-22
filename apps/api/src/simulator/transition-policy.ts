import type { OrderStatus } from "../generated/prisma/client.js";
import { readEnvironment } from "../config/env.js";

export function nextStatus(status: OrderStatus): OrderStatus | null {
  if (status === "PLACED") return "ACCEPTED";
  if (status === "ACCEPTED") return "PREPARING";
  if (status === "PREPARING") return "OUT_FOR_DELIVERY";
  if (status === "OUT_FOR_DELIVERY") return "DELIVERED";
  return null;
}

export function nextTransitionTime(status: OrderStatus, placedAt: Date): Date | null {
  const env = readEnvironment();
  const elapsed = status === "PLACED"
    ? env.simulatorAcceptedSeconds
    : status === "ACCEPTED"
      ? env.simulatorPreparingSeconds
      : status === "PREPARING"
        ? env.simulatorOutSeconds
        : status === "OUT_FOR_DELIVERY"
          ? env.simulatorDeliveredSeconds
          : null;
  if (elapsed === null) return null;
  const base = placedAt.getTime();
  return new Date(base + elapsed * 1000);
}
