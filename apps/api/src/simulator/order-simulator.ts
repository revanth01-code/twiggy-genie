import { prisma } from "../config/prisma.js";
import { readEnvironment } from "../config/env.js";
import { nextStatus, nextTransitionTime } from "./transition-policy.js";

let activeSimulator: OrderSimulator | null = null;

export function setActiveOrderSimulator(simulator: OrderSimulator | null): void {
  activeSimulator = simulator;
}

export async function notifyOrderSimulator(): Promise<void> {
  if (activeSimulator) await activeSimulator.wake();
}

export class OrderSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;

  constructor(private readonly nowProvider: () => Date = () => new Date()) {}

  async start(): Promise<void> {
    if (!readEnvironment().enableOrderSimulator) return;
    this.stopped = false;
    await this.recover();
  }

  async wake(): Promise<void> {
    if (this.stopped) return;
    await this.recover();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async recover(): Promise<void> {
    await this.tick();
  }

  private async tick(): Promise<void> {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      const now = this.nowProvider();
      const active = await prisma.order.findMany({
        where: {
          status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] }
        },
        orderBy: [{ placedAt: "asc" }, { id: "asc" }]
      });
      for (const order of active) {
        if (this.stopped) break;
        let status = order.status;
        let nextAt = nextTransitionTime(status, order.placedAt);
        while (nextAt && nextAt <= now) {
          const target = nextStatus(status);
          if (!target) break;
          const result = await prisma.order.updateMany({
            where: { id: order.id, status },
            data: { status: target, nextTransitionAt: nextTransitionTime(target, order.placedAt) }
          });
          if (result.count === 1) {
            await prisma.orderStatusHistory.create({
              data: { orderId: order.id, status: target, transitionAt: now }
            });
          } else {
            break;
          }
          status = target;
          if (target === "DELIVERED") {
            await prisma.order.updateMany({
              where: { id: order.id, status: "DELIVERED" },
              data: { deliveredAt: now, nextTransitionAt: null }
            });
            break;
          }
          if (target === "CANCELLED") break;
          nextAt = nextTransitionTime(status, order.placedAt);
        }
        if (status !== "DELIVERED" && status !== "CANCELLED") {
          await prisma.order.updateMany({
            where: { id: order.id, status },
            data: { nextTransitionAt: nextTransitionTime(status, order.placedAt) }
          });
        }
      }
      await this.scheduleNext();
    } finally {
      this.running = false;
    }
  }

  private async scheduleNext(): Promise<void> {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    const active = await prisma.order.findMany({
      where: {
        status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
        nextTransitionAt: { not: null }
      },
      select: { nextTransitionAt: true },
      orderBy: [{ nextTransitionAt: "asc" }],
      take: 1
    });
    const first = active[0]?.nextTransitionAt;
    if (!first) {
      this.timer = null;
      return;
    }
    const delay = Math.max(25, first.getTime() - this.nowProvider().getTime());
    this.timer = setTimeout(() => {
      void this.tick();
    }, delay);
  }
}
