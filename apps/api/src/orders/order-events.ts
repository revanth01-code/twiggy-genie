import type { FastifyReply } from "fastify";
import type { OrderStatus } from "../generated/prisma/client.js";
import { prisma } from "../config/prisma.js";
import { CommerceError } from "../common/errors.js";
import { startSse, endSse, writeSse } from "../genie/event-stream.js";

type Snapshot = {
  id: string;
  status: OrderStatus;
  totalPaise: number;
  estimatedEtaMinutes: number;
  statusHistory: { status: OrderStatus; transitionAt: Date }[];
};
type Listener = (snapshot: Snapshot) => void;
const streams = new Set<FastifyReply["raw"]>();
let closing = false;
export function closeOrderStreams() {
  closing = true;
  for (const response of streams) endSse(response);
}

const listeners = new Map<string, Set<Listener>>();
export function subscribe(id: string, listener: Listener) {
  const group = listeners.get(id) ?? new Set<Listener>();
  listeners.set(id, group);
  group.add(listener);
  return () => {
    group.delete(listener);
    if (!group.size && listeners.get(id) === group) listeners.delete(id);
  };
}
export function published(order: Snapshot) {
  for (const listener of listeners.get(order.id) ?? []) listener(order);
}
export function subscriberCount(id: string) {
  return listeners.get(id)?.size ?? 0;
}

export async function streamOrder(userId: string, id: string, reply: FastifyReply) {
  const where = { userId, id };
  const owner = await prisma.order.findFirst({ where, select: { id: true } });
  if (!owner) throw new CommerceError("ORDER_NOT_FOUND", "Order not found", 404);
  const res = reply.raw;
  if (res.destroyed) return;
  const buffered: Snapshot[] = [];
  let ready = false,
    last = 0;
  const push = (o: Snapshot) => {
    if (res.destroyed || res.writableEnded || o.statusHistory.length <= last) return;
    last = o.statusHistory.length;
    const { status, totalPaise, estimatedEtaMinutes } = o;
    const statusHistory = o.statusHistory.map(({ status, transitionAt }) => ({
      status,
      transitionAt
    }));
    writeSse(res, {
      event: "order_status",
      id: String(last),
      data: { id, status, totalPaise, estimatedEtaMinutes, statusHistory }
    });
    if (status === "DELIVERED" || status === "CANCELLED") {
      dispose();
      endSse(res);
    }
  };
  // Authorize first, then buffer commits while reading the initial snapshot.
  const dispose = subscribe(id, (o) => {
    if (ready) push(o);
    else buffered.push(o);
  });
  res.once("close", dispose);
  try {
    const snapshot = await prisma.order.findFirst({
      where,
      select: {
        id: true,
        status: true,
        totalPaise: true,
        estimatedEtaMinutes: true,
        statusHistory: {
          orderBy: { transitionAt: "asc" },
          select: { status: true, transitionAt: true }
        }
      }
    });
    if (!snapshot) throw new CommerceError("ORDER_NOT_FOUND", "Order not found", 404);
    if (res.destroyed || closing) {
      dispose();
      if (closing) endSse(res);
      return;
    }
    const origin = reply.getHeader("access-control-allow-origin");
    if (typeof origin === "string") res.setHeader("access-control-allow-origin", origin);
    res.setHeader("x-accel-buffering", "no");
    reply.hijack();
    streams.add(res);
    res.once("close", () => streams.delete(res));
    startSse(res);
    push(snapshot);
    ready = true;
    for (const event of buffered) push(event);
    buffered.length = 0;
  } catch (e) {
    dispose();
    throw e;
  }
}
